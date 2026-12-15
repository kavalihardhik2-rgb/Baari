import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { buildApp } from '../server/app.ts'
import { openDb, type Db } from '../server/db.ts'
import { callNext, cleanUp } from '../server/queue.ts'
import type { DeskView, PublicView, TicketView } from '../server/views.ts'

// Runs on real Postgres when TEST_DATABASE_URL is set (CI does this), otherwise on PGlite.
let db: Db
let app: Awaited<ReturnType<typeof buildApp>>
let port: number

beforeAll(async () => {
  db = await openDb(process.env.TEST_DATABASE_URL)
  app = await buildApp({ db })
  await app.listen({ port: 0 })
  port = (app.server.address() as AddressInfo).port
})
afterAll(async () => {
  await app.close()
  await db.close()
})

let visitor = 0
/** Each call comes from a new address so the rate limiter stays out of the way. */
async function call(method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, cookie = '') {
  const remoteAddress = `10.0.${visitor >> 8}.${visitor++ & 255}`
  const res = await app.inject({ method, url, payload, headers: { cookie }, remoteAddress })
  return { status: res.statusCode, body: res.json(), cookie: String(res.headers['set-cookie'] ?? '').split(';')[0] }
}

/** Opens a socket and collects the views it is sent. */
function watch<T>(path: string, headers: Record<string, string> = {}) {
  const socket = new WebSocket(`ws://localhost:${port}${path}`, { headers })
  const views: T[] = []
  const closed = new Promise<number>((resolve) => socket.on('close', resolve))
  socket.on('message', (data) => views.push(JSON.parse(String(data))))
  const until = (check: (view: T) => boolean) =>
    expect.poll(() => views.length > 0 && check(views.at(-1)!), { timeout: 3000 }).toBe(true).then(() => views.at(-1)!)
  return { until, closed, close: () => socket.close() }
}

let shops = 0
async function newShop() {
  const email = `owner${shops++}-${Date.now()}@example.com`
  const { cookie } = await call('POST', '/api/signup', { name: 'Test Clinic', email, password: 'long enough' })
  const desk = watch<DeskView>('/ws/desk', { cookie })
  const view = await desk.until(() => true)
  const join = async (name: string) =>
    (await call('POST', `/api/q/${view.slug}/join`, { name, serviceId: view.services[0].id })).body.token as string
  return { email, cookie, desk, slug: view.slug, service: view.services[0], join }
}

describe('accounts', () => {
  it('signs up, rejects a duplicate email, and logs in', async () => {
    const { email } = await newShop()
    const again = await call('POST', '/api/signup', { name: 'Other', email: email.toUpperCase(), password: 'long enough' })
    expect(again.status).toBe(409)
    expect((await call('POST', '/api/login', { email, password: 'wrong' })).status).toBe(401)
    expect((await call('POST', '/api/login', { email, password: 'long enough' })).status).toBe(200)
  })

  it('explains invalid input', async () => {
    const res = await call('POST', '/api/signup', { name: 'A', email: 'nope', password: 'long enough' })
    expect(res).toMatchObject({ status: 400, body: { error: 'Enter a valid email address.' } })
  })

  it('ends the session on log out', async () => {
    const { cookie } = await newShop()
    await call('POST', '/api/logout', undefined, cookie)
    expect((await call('POST', '/api/desk/next', undefined, cookie)).status).toBe(401)
  })

  it('limits repeated login attempts on one account, even from different addresses', async () => {
    const statuses = []
    for (let i = 0; i < 11; i++) statuses.push((await call('POST', '/api/login', { email: 'a@example.com', password: 'x' })).status)
    expect(statuses.at(9)).toBe(401)
    expect(statuses.at(10)).toBe(429)
  })
})

describe('the line', () => {
  it('updates the customer’s phone live, from joining to finished', async () => {
    const { cookie, join, desk } = await newShop()
    const [first, second] = [await join('Asha'), await join('Ravi')]
    const phone = watch<TicketView>(`/ws/ticket/${second}`)
    expect(await phone.until((v) => v.status === 'waiting')).toMatchObject({ number: 2, ahead: 1, shopName: 'Test Clinic' })

    await call('POST', '/api/desk/next', undefined, cookie)
    await phone.until((v) => v.status === 'waiting' && v.ahead === 0 && v.nowServing[0] === 1)
    await call('POST', '/api/desk/next', undefined, cookie)
    await phone.until((v) => v.status === 'serving')

    const { serving } = await desk.until((v) => v.serving.length === 2)
    await call('POST', `/api/desk/tickets/${serving[1].id}/finish`, undefined, cookie)
    await phone.until((v) => v.status === 'done')
    expect(first).not.toBe(second)
  })

  it('never calls the same person twice when staff tap together', async () => {
    const { cookie, join, desk } = await newShop()
    for (let i = 0; i < 6; i++) await join(`Person ${i}`)
    const taps = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/desk/next', undefined, cookie)))
    expect(taps.every((r) => r.status === 200)).toBe(true)
    const view = await desk.until((v) => v.waiting.length === 0)
    expect(new Set(view.serving.map((t) => t.number)).size).toBe(6)
    expect((await call('POST', '/api/desk/next', undefined, cookie)).body.error).toBe('Nobody is waiting.')
  })

  it('gives different numbers to people who join together', async () => {
    const { join, desk } = await newShop()
    await Promise.all(Array.from({ length: 8 }, (_, i) => join(`Person ${i}`)))
    const view = await desk.until((v) => v.waiting.length === 8)
    expect(view.waiting.map((t) => t.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('returns a person to the front when the call is undone', async () => {
    const { cookie, join, desk } = await newShop()
    await join('Asha')
    await join('Ravi')
    await call('POST', '/api/desk/next', undefined, cookie)
    const { serving } = await desk.until((v) => v.serving.length === 1)
    await call('POST', `/api/desk/tickets/${serving[0].id}/put-back`, undefined, cookie)
    const view = await desk.until((v) => v.serving.length === 0)
    expect(view.waiting.map((t) => t.name)).toEqual(['Asha', 'Ravi'])
  })

  it('lets a customer leave once', async () => {
    const { join, desk } = await newShop()
    const token = await join('Asha')
    expect((await call('POST', `/api/t/${token}/leave`)).status).toBe(200)
    expect((await call('POST', `/api/t/${token}/leave`)).status).toBe(409)
    await desk.until((v) => v.waiting.length === 0)
  })

  it('turns customers away while closed, but still takes walk-ins from staff', async () => {
    const { cookie, slug, service, desk } = await newShop()
    await call('PUT', '/api/desk/open', { isOpen: false }, cookie)
    const person = { name: 'Asha', serviceId: service.id }
    expect((await call('POST', `/api/q/${slug}/join`, person)).status).toBe(409)
    expect((await call('POST', '/api/desk/tickets', person, cookie)).status).toBe(200)
    await desk.until((v) => !v.isOpen && v.waiting.length === 1)
  })

  it('wraps ticket numbers after 999', async () => {
    const { slug, join, desk } = await newShop()
    await db.query(`update shops set next_number = 999 where slug = $1`, [slug])
    await join('Last')
    await join('First')
    expect((await desk.until((v) => v.waiting.length === 2)).waiting.map((t) => t.number)).toEqual([999, 1])
  })
})

describe('a busy line', () => {
  const CUSTOMERS = ['Jayavardhan', 'Ayush', 'Manognya', 'Rehaan', 'Renuka', 'Hrishikesh', 'Vamshi']

  async function busyShop() {
    const shop = await newShop()
    const tokens: string[] = []
    for (const name of CUSTOMERS) tokens.push(await shop.join(name))
    const view = await shop.desk.until((v) => v.waiting.length === CUSTOMERS.length)
    return { ...shop, tokens, view }
  }

  it('keeps everyone in order, with waits that never get shorter down the line', async () => {
    const { view } = await busyShop()
    expect(view.waiting.map((t) => t.name)).toEqual(CUSTOMERS)
    expect(view.waiting.map((t) => t.number)).toEqual([1, 2, 3, 4, 5, 6, 7])
    const highs = view.waiting.map((t) => t.wait.high)
    expect(highs).toEqual([...highs].sort((a, b) => a - b))
  })

  it('serves everyone in the order they joined', async () => {
    const { cookie, desk } = await busyShop()
    const served: string[] = []
    for (let i = 0; i < CUSTOMERS.length; i++) {
      await call('POST', '/api/desk/next', undefined, cookie)
      const { serving } = await desk.until((v) => v.serving.length === 1 && v.serving[0].number === i + 1)
      served.push(serving[0].name)
      await call('POST', `/api/desk/tickets/${serving[0].id}/finish`, undefined, cookie)
    }
    expect(served).toEqual(CUSTOMERS)
    const { stats } = await desk.until((v) => v.serving.length === 0 && v.waiting.length === 0)
    expect(stats.served).toBe(CUSTOMERS.length)
  })

  it('moves people up when someone leaves or misses their turn', async () => {
    const { cookie, desk, tokens } = await busyShop()
    const vamshi = watch<TicketView>(`/ws/ticket/${tokens[6]}`)
    await vamshi.until((v) => v.status === 'waiting' && v.ahead === 6)

    await call('POST', `/api/t/${tokens[2]}/leave`) // Manognya leaves
    await vamshi.until((v) => v.status === 'waiting' && v.ahead === 5)

    await call('POST', '/api/desk/next', undefined, cookie) // Jayavardhan is called but is not there
    const { serving } = await desk.until((v) => v.serving.length === 1)
    await call('POST', `/api/desk/tickets/${serving[0].id}/no-show`, undefined, cookie)
    await vamshi.until((v) => v.status === 'waiting' && v.ahead === 4)

    const view = await desk.until((v) => v.serving.length === 0)
    expect(view.waiting.map((t) => t.name)).toEqual(['Ayush', 'Rehaan', 'Renuka', 'Hrishikesh', 'Vamshi'])
    expect(view.stats.served).toBe(0)
  })
})

describe('privacy and access', () => {
  it('does not show names or tokens on the public screen', async () => {
    const { slug, join } = await newShop()
    const token = await join('Asha Secret')
    const view = await watch<PublicView>(`/ws/shop/${slug}`).until((v) => v.waiting === 1)
    expect(JSON.stringify(view)).not.toMatch(/Asha Secret/)
    expect(JSON.stringify(view)).not.toContain(token)
  })

  it('stops one shop from changing another shop’s tickets or services', async () => {
    const mine = await newShop()
    const theirs = await newShop()
    await theirs.join('Asha')
    const { waiting } = await theirs.desk.until((v) => v.waiting.length === 1)
    expect((await call('POST', `/api/desk/tickets/${waiting[0].id}/remove`, undefined, mine.cookie)).status).toBe(409)

    const settings = { name: 'Mine', staff: 1, services: [{ id: theirs.service.id, name: 'Hijacked', minutes: 1 }] }
    await call('PUT', '/api/desk/settings', settings, mine.cookie)
    const { rows } = await db.query(`select name from services where id = $1`, [theirs.service.id])
    expect(rows[0].name).toBe('General')
  })

  it('closes the desk socket for strangers and for other websites', async () => {
    const { cookie } = await newShop()
    expect(await watch('/ws/desk').closed).toBe(4401)
    expect(await watch('/ws/desk', { cookie, origin: 'https://evil.example' }).closed).toBe(4401)
    expect(await watch('/ws/ticket/unknown').closed).toBe(4404)
  })
})

describe('settings, demo and clean-up', () => {
  it('edits, adds and hides services', async () => {
    const { cookie, service, desk } = await newShop()
    const save = (services: object[]) => call('PUT', '/api/desk/settings', { name: 'Renamed', staff: 3, services }, cookie)
    await save([{ ...service, minutes: 20 }, { name: 'Checkup', minutes: 10 }])
    const view = await desk.until((v) => v.services.length === 2)
    expect(view).toMatchObject({ name: 'Renamed', staff: 3, services: [{ name: 'General', minutes: 20 }, { name: 'Checkup' }] })
    await save([view.services[1]])
    await desk.until((v) => v.services.length === 1 && v.services[0].name === 'Checkup')
    expect((await save([])).body.error).toBe('Add at least one service.')
  })

  it('starts a demo with a line, history and learned estimates', async () => {
    const { cookie } = await call('POST', '/api/demo')
    const view = await watch<DeskView>('/ws/desk', { cookie }).until(() => true)
    expect(view).toMatchObject({ isDemo: true, staff: 2 })
    expect(view.serving).toHaveLength(2)
    expect(view.waiting.map((t) => t.number)).toEqual([43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54])
    expect(view.stats.served).toBeGreaterThan(40)
    expect(view.stats.onTime).toBeLessThan(view.stats.predicted)
    expect(view.waiting[4].wait.high).toBeGreaterThan(view.waiting[0].wait.high)
  })

  it('gives the next customer in the demo the number after the last one', async () => {
    const { cookie } = await call('POST', '/api/demo')
    const desk = watch<DeskView>('/ws/desk', { cookie })
    const { slug, services } = await desk.until(() => true)
    await call('POST', `/api/q/${slug}/join`, { name: 'Asha', serviceId: services[0].id })
    const view = await desk.until((v) => v.waiting.length === 13)
    expect(view.waiting.at(-1)).toMatchObject({ name: 'Asha', number: 55 })
  })

  it('erases names a day after the visit and closes forgotten tickets', async () => {
    const { join } = await newShop()
    const [old, forgotten] = [await join('Old Visit'), await join('Forgotten')]
    await db.query(`update tickets set status = 'left', ended_at = now() - interval '25 hours' where token = $1`, [old])
    await db.query(`update tickets set joined_at = now() - interval '13 hours' where token = $1`, [forgotten])
    await cleanUp(db)
    const { rows } = await db.query(`select name, status from tickets where token = any($1) order by id`, [[old, forgotten]])
    expect(rows).toEqual([{ name: '', status: 'left' }, { name: 'Forgotten', status: 'left' }])
  })

  it('has nobody to call in an empty shop', async () => {
    expect(await callNext(db, -1)).toBe(false)
  })
})
