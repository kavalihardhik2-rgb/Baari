import { newToken } from './auth.ts'
import type { Db } from './db.ts'
import { fitDuration, simulateWaits, type Duration, type Range } from './estimate.ts'
import type { DeskView, PublicView, TicketView } from './views.ts'

const MAX_WAITING = 100

type Shop = { id: number; slug: string; name: string; is_demo: boolean; is_open: boolean; staff: number }
type Service = { id: number; name: string; minutes: number; active: boolean; history: number[] | null }
type Ticket = {
  id: number
  token: string
  number: number
  name: string
  service_id: number
  status: 'waiting' | 'serving'
  joined_at: Date
  called_at: Date | null
}

export type ShopState = {
  shop: Shop
  services: Service[]
  serving: Ticket[]
  waiting: Ticket[]
  /** One per waiting ticket, in order. */
  waits: Range[]
  /** For somebody who joins now. */
  nextWait: Range
}

/** Everything the three kinds of screen need, read once per update and shared between them. */
export async function loadState(db: Db, shopId: number): Promise<ShopState | null> {
  const shop = (await db.query<Shop>(`select id, slug, name, is_demo, is_open, staff from shops where id = $1`, [shopId]))
    .rows[0]
  if (!shop) return null

  // Visits under 30 seconds or over 4 hours are mis-taps or forgotten tickets, not real lengths.
  const { rows: services } = await db.query<Service>(
    `select s.id, s.name, s.minutes, s.active, h.history
     from services s
     left join lateral (
       select array_agg(seconds order by ended_at desc) as history from (
         select extract(epoch from ended_at - called_at)::float8 as seconds, ended_at
         from tickets
         where service_id = s.id and status = 'done'
           and ended_at - called_at between interval '30 seconds' and interval '4 hours'
         order by ended_at desc limit 60
       ) recent
     ) h on true
     where s.shop_id = $1
     order by s.id`,
    [shopId],
  )
  const { rows: tickets } = await db.query<Ticket>(
    `select id, token, number, name, service_id, status, joined_at, called_at
     from tickets where shop_id = $1 and status in ('waiting', 'serving') order by id`,
    [shopId],
  )

  const durations = new Map<number, Duration>(services.map((s) => [s.id, fitDuration(s.minutes, s.history ?? [])]))
  const serving = tickets.filter((t) => t.status === 'serving')
  const waiting = tickets.filter((t) => t.status === 'waiting')
  const waits = simulateWaits(
    shop.staff,
    serving.map((t) => ({
      duration: durations.get(t.service_id)!,
      elapsed: Math.max(0, (Date.now() - t.called_at!.getTime()) / 1000),
    })),
    waiting.map((t) => durations.get(t.service_id)!),
  )
  const nextWait = waits.pop()!
  return { shop, services, serving, waiting, waits, nextWait }
}

export function publicView(s: ShopState): PublicView {
  return {
    kind: 'public',
    slug: s.shop.slug,
    name: s.shop.name,
    isOpen: s.shop.is_open,
    services: s.services.filter((x) => x.active).map(({ id, name }) => ({ id, name })),
    waiting: s.waiting.length,
    wait: s.nextWait,
  }
}

export function ticketView(s: ShopState, token: string): TicketView | null {
  const shop = { kind: 'ticket' as const, slug: s.shop.slug, shopName: s.shop.name }
  const nowServing = s.serving.map((t) => t.number)
  const index = s.waiting.findIndex((t) => t.token === token)
  if (index >= 0) {
    const t = s.waiting[index]
    return { ...shop, status: 'waiting', number: t.number, name: t.name, ahead: index, wait: s.waits[index], nowServing }
  }
  const t = s.serving.find((t) => t.token === token)
  return t ? { ...shop, status: 'serving', number: t.number, name: t.name, nowServing } : null
}

/** A ticket that is no longer in the line. */
export async function closedTicketView(db: Db, token: string): Promise<TicketView | null> {
  const { rows } = await db.query(
    `select t.status, t.number, t.name, s.slug, s.name as shop_name
     from tickets t join shops s on s.id = t.shop_id where t.token = $1`,
    [token],
  )
  const t = rows[0]
  return t
    ? { kind: 'ticket', slug: t.slug, shopName: t.shop_name, status: t.status, number: t.number, name: t.name, nowServing: [] }
    : null
}

export async function deskView(db: Db, s: ShopState): Promise<DeskView> {
  const { rows } = await db.query(
    `select
       count(*) filter (where status = 'done')::int as served,
       coalesce(avg(extract(epoch from called_at - joined_at)), 0)::float8 as avg_wait,
       count(*) filter (where predicted_high is not null)::int as predicted,
       count(*) filter (where extract(epoch from called_at - joined_at)
         between predicted_low - 60 and predicted_high + 60)::int as on_time
     from tickets
     where shop_id = $1 and called_at > now() - interval '24 hours' and status in ('serving', 'done')`,
    [s.shop.id],
  )
  const names = new Map(s.services.map((x) => [x.id, x.name]))
  return {
    kind: 'desk',
    slug: s.shop.slug,
    name: s.shop.name,
    isDemo: s.shop.is_demo,
    isOpen: s.shop.is_open,
    staff: s.shop.staff,
    services: s.services.filter((x) => x.active).map(({ id, name, minutes }) => ({ id, name, minutes })),
    serving: s.serving.map((t) => ({
      id: t.id,
      number: t.number,
      name: t.name,
      service: names.get(t.service_id)!,
      since: t.called_at!.toISOString(),
    })),
    waiting: s.waiting.map((t, i) => ({
      id: t.id,
      number: t.number,
      name: t.name,
      service: names.get(t.service_id)!,
      since: t.joined_at.toISOString(),
      wait: s.waits[i],
    })),
    stats: {
      served: rows[0].served,
      avgWaitMinutes: Math.round(rows[0].avg_wait / 60),
      predicted: rows[0].predicted,
      onTime: rows[0].on_time,
    },
  }
}

export type JoinResult = { token: string } | { error: string }

export async function join(db: Db, shopId: number, serviceId: number, name: string): Promise<JoinResult> {
  const state = await loadState(db, shopId)
  if (!state) return { error: 'This queue no longer exists.' }
  if (!state.services.some((s) => s.id === serviceId && s.active)) return { error: 'Pick a service from the list.' }
  if (state.waiting.length >= MAX_WAITING) return { error: 'The line is full right now. Try again later.' }

  // Updating the shop row locks it, so two people joining together always get different numbers.
  const token = newToken()
  await db.query(
    `with counter as (
       update shops set next_number = next_number % 999 + 1 where id = $1
       returning (next_number + 997) % 999 + 1 as number
     )
     insert into tickets (token, shop_id, service_id, number, name, predicted_low, predicted_high)
     select $2, $1, $3, number, $4, $5, $6 from counter`,
    [shopId, token, serviceId, name, Math.round(state.nextWait.low), Math.round(state.nextWait.high)],
  )
  return { token }
}

/** `skip locked` means two staff tapping "Call next" together call two different people. */
export async function callNext(db: Db, shopId: number): Promise<boolean> {
  const { rows } = await db.query(
    `update tickets set status = 'serving', called_at = now()
     where id = (
       select id from tickets where shop_id = $1 and status = 'waiting'
       order by id limit 1 for update skip locked
     )
     returning id`,
    [shopId],
  )
  return rows.length > 0
}

const ACTIONS = {
  finish: `update tickets set status = 'done', ended_at = now() where shop_id = $1 and id = $2 and status = 'serving' returning id`,
  'no-show': `update tickets set status = 'no_show', ended_at = now() where shop_id = $1 and id = $2 and status = 'serving' returning id`,
  'put-back': `update tickets set status = 'waiting', called_at = null where shop_id = $1 and id = $2 and status = 'serving' returning id`,
  remove: `update tickets set status = 'left', ended_at = now() where shop_id = $1 and id = $2 and status = 'waiting' returning id`,
}
export type Action = keyof typeof ACTIONS
export const actionNames = Object.keys(ACTIONS) as [Action, ...Action[]]

export async function act(db: Db, shopId: number, ticketId: number, action: Action): Promise<boolean> {
  return (await db.query(ACTIONS[action], [shopId, ticketId])).rows.length > 0
}

/** Returns the shop whose line changed, or null if the ticket was not waiting. */
export async function leave(db: Db, token: string): Promise<number | null> {
  const { rows } = await db.query(
    `update tickets set status = 'left', ended_at = now() where token = $1 and status = 'waiting' returning shop_id`,
    [token],
  )
  return rows[0]?.shop_id ?? null
}

/** Hourly: drop old demos and sessions, close forgotten tickets, and erase names a day after the visit. */
export async function cleanUp(db: Db): Promise<void> {
  await db.query(`delete from shops where is_demo and created_at < now() - interval '24 hours'`)
  await db.query(`delete from sessions where expires_at < now()`)
  await db.query(
    `update tickets set status = case status when 'waiting' then 'left' else 'no_show' end, ended_at = now()
     where status in ('waiting', 'serving') and coalesce(called_at, joined_at) < now() - interval '12 hours'`,
  )
  await db.query(`update tickets set name = '' where name <> '' and ended_at < now() - interval '24 hours'`)
}
