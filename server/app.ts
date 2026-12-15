import { existsSync } from 'node:fs'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import websocket from '@fastify/websocket'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { z } from 'zod'
import { checkPassword, createSession, endSession, hashPassword, newToken, SESSION_DAYS, sessionShop } from './auth.ts'
import type { Db } from './db.ts'
import { createDemoShop } from './demo.ts'
import { createLive } from './live.ts'
import { act, actionNames, callNext, join, leave } from './queue.ts'
import { NOT_FOUND, SIGNED_OUT } from './views.ts'

const COOKIE = 'baari_session'

const shopName = z.string().trim().min(1, 'Enter a shop name.').max(60, 'Keep the shop name under 60 characters.')
const services = z
  .array(
    z.object({
      id: z.number().int().optional(),
      name: z.string().trim().min(1, 'Give every service a name.').max(40, 'Keep service names under 40 characters.'),
      minutes: z.number().int().min(1, 'Minutes must be between 1 and 240.').max(240, 'Minutes must be between 1 and 240.'),
    }),
  )
  .min(1, 'Add at least one service.')
  .max(20, 'You can have up to 20 services.')
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.'))

const Signup = z.object({
  name: shopName,
  email,
  password: z.string().min(8, 'Use at least 8 characters for the password.').max(200),
})
const Login = z.object({ email, password: z.string().max(200) })
const Settings = z.object({ name: shopName, staff: z.number().int().min(1).max(20), services })
const Open = z.object({ isOpen: z.boolean() })
const Join = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(40, 'Keep the name under 40 characters.'),
  serviceId: z.number().int(),
})
const TicketAction = z.object({ id: z.coerce.number().int().max(2 ** 31 - 1), action: z.enum(actionNames) })

type Options = { db: Db; production?: boolean; logger?: boolean; webRoot?: string }

export async function buildApp({ db, production = false, logger = false, webRoot }: Options) {
  // In production the app sits behind the host's proxy, which sets the visitor's address.
  const app = Fastify({ logger, trustProxy: production })
  const live = createLive(db, (err) => app.log.error(err))

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        'script-src': ["'self'"],
        'connect-src': ["'self'"],
        // Would break http:// on a local network, where shops may try this out first.
        'upgrade-insecure-requests': null,
      },
    },
  })
  await app.register(cookie)
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' })
  await app.register(websocket, { options: { maxPayload: 1024 } })

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: err.issues[0].message })
    if (err.statusCode === 429) return reply.code(429).send({ error: 'Too many tries. Wait a minute, then try again.' })
    if (err.statusCode >= 400 && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message })
    req.log.error(err)
    return reply.code(500).send({ error: 'Something went wrong on our side. Try again.' })
  })
  app.addHook('onClose', async () => live.stop())

  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } })

  async function signIn(reply: FastifyReply, shopId: number) {
    reply.setCookie(COOKIE, await createSession(db, shopId), {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: production,
      maxAge: SESSION_DAYS * 86_400,
    })
    return { ok: true }
  }

  /** Runs a staff action, then updates every screen. The handler returns an error message, a reply, or null. */
  const staff = (handler: (shopId: number, req: FastifyRequest) => Promise<string | object | null>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      const shopId = await sessionShop(db, req.cookies[COOKIE])
      if (!shopId) return reply.code(401).send({ error: 'Log in again to continue.' })
      const result = await handler(shopId, req)
      if (typeof result === 'string') return reply.code(409).send({ error: result })
      await live.refresh(shopId)
      return result ?? { ok: true }
    }

  app.get('/healthz', async () => {
    await db.query('select 1')
    return { ok: true }
  })

  // Accounts

  app.post('/api/signup', limit(10), async (req, reply) => {
    const body = Signup.parse(req.body)
    const base = body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30)
    const slug = [base, newToken().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)].filter(Boolean).join('-')
    const { rows } = await db.query(
      `with shop as (
         insert into shops (slug, name, email, password_hash) values ($1, $2, $3, $4)
         on conflict (email) do nothing returning id
       )
       insert into services (shop_id, name, minutes) select id, 'General', 15 from shop returning shop_id`,
      [slug, body.name, body.email, await hashPassword(body.password)],
    )
    if (!rows[0]) return reply.code(409).send({ error: 'That email already has a queue. Log in instead.' })
    return signIn(reply, rows[0].shop_id)
  })

  // Counted per email rather than per address, so guessing from many addresses is limited too.
  const loginLimit = {
    max: 10,
    timeWindow: '1 minute',
    hook: 'preHandler' as const,
    keyGenerator: (req: FastifyRequest) => `login:${String((req.body as any)?.email).trim().toLowerCase()}`,
  }
  app.post('/api/login', { config: { rateLimit: loginLimit } }, async (req, reply) => {
    const body = Login.parse(req.body)
    const { rows } = await db.query(`select id, password_hash from shops where email = $1`, [body.email])
    if (!rows[0] || !(await checkPassword(body.password, rows[0].password_hash))) {
      return reply.code(401).send({ error: 'That email and password do not match.' })
    }
    return signIn(reply, rows[0].id)
  })

  app.post('/api/logout', async (req, reply) => {
    const token = req.cookies[COOKIE]
    if (token) await endSession(db, token)
    reply.clearCookie(COOKIE, { path: '/' })
    return { ok: true }
  })

  app.post('/api/demo', limit(5), async (_req, reply) => signIn(reply, await createDemoShop(db)))

  // Customers

  app.post<{ Params: { slug: string } }>('/api/q/:slug/join', limit(20), async (req, reply) => {
    const body = Join.parse(req.body)
    const { rows } = await db.query(`select id, is_open from shops where slug = $1`, [req.params.slug])
    if (!rows[0]) return reply.code(404).send({ error: 'This queue no longer exists.' })
    if (!rows[0].is_open) return reply.code(409).send({ error: 'This queue is closed right now.' })
    const result = await join(db, rows[0].id, body.serviceId, body.name)
    if ('error' in result) return reply.code(409).send(result)
    await live.refresh(rows[0].id)
    return result
  })

  app.post<{ Params: { token: string } }>('/api/t/:token/leave', async (req, reply) => {
    const shopId = await leave(db, req.params.token)
    if (!shopId) return reply.code(409).send({ error: 'You are no longer waiting in this line.' })
    await live.refresh(shopId)
    return { ok: true }
  })

  // Staff

  app.post('/api/desk/next', staff(async (shopId) => ((await callNext(db, shopId)) ? null : 'Nobody is waiting.')))

  // Walk-ins without a phone. Works while the queue is closed, because staff decide who still gets in.
  app.post(
    '/api/desk/tickets',
    staff(async (shopId, req) => {
      const body = Join.parse(req.body)
      const result = await join(db, shopId, body.serviceId, body.name)
      return 'error' in result ? result.error : null
    }),
  )

  app.post(
    '/api/desk/tickets/:id/:action',
    staff(async (shopId, req) => {
      const { id, action } = TicketAction.parse(req.params)
      return (await act(db, shopId, id, action)) ? null : 'Someone already updated that ticket.'
    }),
  )

  app.put(
    '/api/desk/open',
    staff(async (shopId, req) => {
      await db.query(`update shops set is_open = $2 where id = $1`, [shopId, Open.parse(req.body).isOpen])
      return null
    }),
  )

  app.put(
    '/api/desk/settings',
    staff(async (shopId, req) => {
      const body = Settings.parse(req.body)
      // Removed services are hidden, not deleted, because old tickets still point at them.
      await db.query(
        `with incoming as (
           select * from jsonb_to_recordset($4::jsonb) as x(id int, name text, minutes int)
         ), shop as (
           update shops set name = $2, staff = $3 where id = $1
         ), changed as (
           update services s set name = i.name, minutes = i.minutes
           from incoming i where s.id = i.id and s.shop_id = $1
         ), removed as (
           update services set active = false
           where shop_id = $1 and id not in (select id from incoming where id is not null)
         )
         insert into services (shop_id, name, minutes) select $1, name, minutes from incoming where id is null`,
        [shopId, body.name, body.staff, JSON.stringify(body.services)],
      )
      const { rows } = await db.query(`select id from services where shop_id = $1 and active order by id`, [shopId])
      return { services: rows }
    }),
  )

  // Live updates

  app.get<{ Params: { slug: string } }>('/ws/shop/:slug', { websocket: true }, async (socket, req) => {
    const { rows } = await db.query(`select id from shops where slug = $1`, [req.params.slug])
    if (rows[0]) live.add(rows[0].id, socket, { kind: 'public' })
    else socket.close(NOT_FOUND)
  })

  app.get<{ Params: { token: string } }>('/ws/ticket/:token', { websocket: true }, async (socket, req) => {
    const { token } = req.params
    const { rows } = await db.query(`select shop_id from tickets where token = $1`, [token])
    if (rows[0]) live.add(rows[0].shop_id, socket, { kind: 'ticket', token })
    else socket.close(NOT_FOUND)
  })

  app.get('/ws/desk', { websocket: true }, async (socket, req) => {
    // Browsers send cookies on WebSocket requests from other sites too, so check where this came from.
    const sameSite = !req.headers.origin || new URL(req.headers.origin).host === req.headers.host
    const shopId = sameSite ? await sessionShop(db, req.cookies[COOKIE]) : null
    if (shopId) live.add(shopId, socket, { kind: 'desk' })
    else socket.close(SIGNED_OUT)
  })

  // The built web app. In development Vite serves it instead.

  if (webRoot && existsSync(webRoot)) {
    await app.register(fastifyStatic, {
      root: webRoot,
      setHeaders: (res, path) => {
        if (path.includes('/assets/')) res.header('cache-control', 'public, max-age=31536000, immutable')
      },
    })
  }
  app.setNotFoundHandler((req, reply) => {
    const isPage = (req.method === 'GET' || req.method === 'HEAD') && webRoot && !/^\/(api|ws|assets)\//.test(req.url)
    return isPage ? reply.sendFile('index.html') : reply.code(404).send({ error: 'Not found.' })
  })

  return app
}
