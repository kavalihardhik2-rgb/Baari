import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { Db } from './db.ts'

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>

export const SESSION_DAYS = 30
export const newToken = () => randomBytes(16).toString('base64url')
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt, 32)).toString('hex')}`
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'))
  return timingSafeEqual(await derive(password, salt, 32), hash)
}

/** Only a hash of the token is stored, so a leaked database does not leak sessions. */
export async function createSession(db: Db, shopId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  await db.query(
    `insert into sessions (token_hash, shop_id, expires_at) values ($1, $2, now() + make_interval(days => $3))`,
    [hashToken(token), shopId, SESSION_DAYS],
  )
  return token
}

export async function sessionShop(db: Db, token: string | undefined): Promise<number | null> {
  if (!token) return null
  const { rows } = await db.query(`select shop_id from sessions where token_hash = $1 and expires_at > now()`, [
    hashToken(token),
  ])
  return rows[0]?.shop_id ?? null
}

export async function endSession(db: Db, token: string): Promise<void> {
  await db.query(`delete from sessions where token_hash = $1`, [hashToken(token)])
}
