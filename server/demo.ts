import { newToken } from './auth.ts'
import type { Db } from './db.ts'
import { mulberry32 } from './estimate.ts'

const SERVICES = [
  { name: 'Haircut', minutes: 25, real: 29 },
  { name: 'Beard trim', minutes: 15, real: 12 },
  { name: 'Colour', minutes: 60, real: 68 },
]
const WAITING = [
  ['Meera', 0, 33],
  ['Arjun', 1, 31],
  ['Sana', 0, 28],
  ['Rohan', 2, 25],
  ['Divya', 1, 22],
  ['Jayavardhan', 0, 19],
  ['Ayush', 1, 16],
  ['Manognya', 0, 13],
  ['Rehaan', 1, 10],
  ['Renuka', 0, 7],
  ['Hrishikesh', 1, 4],
  ['Vamshi', 1, 2],
] as const

/** A sample salon with a few people in line and enough past visits for the estimates to be learned. */
export async function createDemoShop(db: Db): Promise<number> {
  const slug = `demo-${newToken().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}`
  const { rows } = await db.query(
    `insert into shops (slug, name, is_demo, staff, next_number) values ($1, 'Kiran''s Salon', true, 2, 55) returning id`,
    [slug],
  )
  const shopId: number = rows[0].id
  const { rows: services } = await db.query(
    `insert into services (shop_id, name, minutes) select $1, s.name, s.minutes
     from jsonb_to_recordset($2::jsonb) as s(name text, minutes int) returning id`,
    [shopId, JSON.stringify(SERVICES)],
  )

  const random = mulberry32(7)
  const past = Array.from({ length: 60 }, (_, i) => {
    const service = i % 5 === 4 ? 2 : i % 2
    const calledAgo = 100 + i * 22 // minutes
    const wait = 6 + random() * 18
    return {
      service_id: services[service].id,
      token: newToken(),
      number: ((39 - i + 999 * 2) % 999) + 1,
      joined: calledAgo + wait,
      called: calledAgo,
      ended: calledAgo - SERVICES[service].real * (0.75 + random() * 0.5),
      low: Math.round((wait - 7 + random() * 9) * 60),
      high: Math.round((wait + 3 + random() * 7) * 60),
    }
  })
  await db.query(
    `insert into tickets (shop_id, service_id, token, number, name, status, joined_at, called_at, ended_at, predicted_low, predicted_high)
     select $1, t.service_id, t.token, t.number, '', 'done',
       now() - make_interval(secs => t.joined * 60), now() - make_interval(secs => t.called * 60),
       now() - make_interval(secs => t.ended * 60), t.low, t.high
     from jsonb_to_recordset($2::jsonb)
       as t(service_id int, token text, number int, joined float8, called float8, ended float8, low int, high int)
     order by t.called desc`,
    [shopId, JSON.stringify(past)],
  )

  const now = [
    { name: 'Farah', service: 0, number: 41, status: 'serving', joined: 41, called: 16 },
    { name: 'Dev', service: 1, number: 42, status: 'serving', joined: 36, called: 5 },
    ...WAITING.map(([name, service, joined], i) => ({ name, service, number: 43 + i, status: 'waiting', joined, called: null })),
  ].map((t) => ({ ...t, service_id: services[t.service].id, token: newToken() }))
  await db.query(
    `insert into tickets (shop_id, service_id, token, number, name, status, joined_at, called_at)
     select $1, t.service_id, t.token, t.number, t.name, t.status,
       now() - make_interval(mins => t.joined), now() - make_interval(mins => t.called)
     from jsonb_to_recordset($2::jsonb)
       as t(service_id int, token text, number int, name text, status text, joined int, called int)
     order by t.number`,
    [shopId, JSON.stringify(now)],
  )
  return shopId
}
