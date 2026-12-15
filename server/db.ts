import pg from 'pg'
import { PGlite } from '@electric-sql/pglite'

export type Db = {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
  close(): Promise<void>
}

const SCHEMA = [
  `create table if not exists shops (
    id int generated always as identity primary key,
    slug text not null unique,
    name text not null,
    email text unique,
    password_hash text,
    is_demo boolean not null default false,
    is_open boolean not null default true,
    staff int not null default 1,
    next_number int not null default 1,
    created_at timestamptz not null default now()
  )`,
  `create table if not exists sessions (
    token_hash text primary key,
    shop_id int not null references shops on delete cascade,
    expires_at timestamptz not null
  )`,
  `create table if not exists services (
    id int generated always as identity primary key,
    shop_id int not null references shops on delete cascade,
    name text not null,
    minutes int not null,
    active boolean not null default true
  )`,
  `create index if not exists services_shop on services (shop_id)`,
  `create table if not exists tickets (
    id int generated always as identity primary key,
    token text not null unique,
    shop_id int not null references shops on delete cascade,
    service_id int not null references services on delete cascade,
    number int not null,
    name text not null,
    status text not null default 'waiting'
      check (status in ('waiting', 'serving', 'done', 'no_show', 'left')),
    joined_at timestamptz not null default now(),
    called_at timestamptz,
    ended_at timestamptz,
    predicted_low int,
    predicted_high int
  )`,
  `create index if not exists tickets_shop_status on tickets (shop_id, status, id)`,
  `create index if not exists tickets_service_done on tickets (service_id, ended_at desc) where status = 'done'`,
]

/** Postgres when a URL is given, otherwise PGlite (Postgres compiled to WASM) so there is nothing to install. */
export async function openDb(url?: string, localDir?: string): Promise<Db> {
  let db: Db
  if (url) {
    const pool = new pg.Pool({ connectionString: url })
    pool.on('error', (err) => console.error('Idle database connection failed:', err.message))
    db = { query: (sql, params) => pool.query(sql, params) as any, close: () => pool.end() }
  } else {
    const lite = new PGlite(localDir)
    db = { query: (sql, params) => lite.query(sql, params) as any, close: () => lite.close() }
  }
  for (const statement of SCHEMA) await db.query(statement)
  return db
}
