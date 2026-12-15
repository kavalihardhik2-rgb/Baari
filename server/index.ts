import { fileURLToPath } from 'node:url'
import { buildApp } from './app.ts'
import { openDb } from './db.ts'
import { cleanUp } from './queue.ts'

const production = process.env.NODE_ENV === 'production'
if (production && !process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL to a Postgres connection string.')
  process.exit(1)
}

const db = await openDb(process.env.DATABASE_URL, './.data')
const app = await buildApp({
  db,
  production,
  logger: true,
  webRoot: production ? fileURLToPath(new URL('../dist', import.meta.url)) : undefined,
})

const runCleanUp = () => cleanUp(db).catch((err) => app.log.error(err))
void runCleanUp()
setInterval(runCleanUp, 3_600_000).unref()

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    await db.close()
    process.exit(0)
  })
}

await app.listen({ port: Number(process.env.PORT ?? 3000), host: '0.0.0.0' })
