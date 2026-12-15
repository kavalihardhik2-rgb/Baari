# Baari

[![CI](https://github.com/kavalihardhik2-rgb/baari/actions/workflows/ci.yml/badge.svg)](https://github.com/kavalihardhik2-rgb/baari/actions/workflows/ci.yml)

A live queue for small clinics and salons. Customers scan a QR code at the door, take a number and watch
their wait on their own phone. There is no app to install and no account to make. *Baari* means "turn" in Hindi.

![Home page](docs/home.png)

| On the customer's phone: join, wait, your turn | At the counter |
| --- | --- |
| ![Joining, waiting and being called](docs/phone.png) | ![Staff screen](docs/desk.png) |

## Run it

You need Node 22.18 or newer. There is no database to install: without `DATABASE_URL`, development uses
[PGlite](https://pglite.dev), which is Postgres running inside Node.

```bash
npm install
npm run dev
```

Open http://localhost:5173 and choose **Try a sample salon**. To join from a phone on the same wifi, open
the address Vite prints next to "Network" and scan the code from there.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests. Set `TEST_DATABASE_URL` to run them on real Postgres, as CI does |
| `npm run typecheck` | Checks types |
| `npm run eval` | Compares the wait-time predictor with the usual shortcut |
| `docker compose up --build` | Runs the production image with Postgres |

## Put it online

1. Create a Postgres database, for example on [Neon](https://neon.com), and copy its connection string.
2. [Deploy to Render](https://render.com/deploy?repo=https://github.com/kavalihardhik2-rgb/baari) and paste
   the string when it asks for `DATABASE_URL`.

The tables are created on first start. Any host that runs a Docker container and allows WebSockets works too.
Run it behind a proxy that sets `X-Forwarded-For` and serves HTTPS: login cookies are only sent over HTTPS.

## How it works

```mermaid
flowchart LR
  C[Customer's phone] -- join, leave --> API
  S[Staff screen] -- call next, finish --> API
  API[Fastify API] --> DB[(Postgres)]
  API -- shop changed --> L[Live rooms]
  L --> DB
  L --> P[Wait predictor]
  L -- own view over WebSocket --> C
  L -- own view over WebSocket --> S
```

### Predicting the wait ([`server/estimate.ts`](server/estimate.ts))

1. **Learn how long each service takes.** The owner types in a guess. It counts as four visits, and real
   visits are blended in as they finish, with recent ones counting more. A new shop gets sensible numbers on
   day one, and a wrong guess fades.
2. **Play the line forward 800 times.** Each run draws a random length for every visit, takes into account
   how long the current visits have already lasted, and gives each person the first staff member to be free.
   The customer sees the 20th to 80th percentile as a range.

`npm run eval` tests this on 60 simulated days in a shop whose owner guessed the lengths wrong:

| Method | Average error |
| --- | --- |
| People ahead × the owner's minutes ÷ staff | 16.6 min |
| People ahead × true average minutes ÷ staff | 24.6 min |
| Baari | **7.8 min** |

The real wait fell inside the range 61% of the time, against a target of 60%. These are synthetic days, so they
show that the method works, not how accurate it will be in a given shop. The staff screen counts how often
real calls land inside the range.

### Keeping screens in step ([`server/live.ts`](server/live.ts))

- Every message is the full current view, not a change to apply. A phone that slept through ten updates is
  right again after one message.
- Updates run one at a time per shop, and changes that arrive meanwhile are merged into one more run. An
  older state can never overwrite a newer one.
- The server pings every 20 seconds and drops dead connections. Phones reconnect with growing, randomised
  delays, and at once when the screen wakes.

### Two staff tapping at the same time ([`server/queue.ts`](server/queue.ts))

"Call next" is one `UPDATE` with `FOR UPDATE SKIP LOCKED`, so simultaneous taps call different people. Joining
locks the shop's counter row, so ticket numbers are never repeated. Tests cover both.

### Security and privacy

- Passwords are hashed with scrypt, and only a hash of each session token is stored
- Cookies are `HttpOnly` and `SameSite=Lax`, and the staff WebSocket also checks where the request came from
- Requests are rate limited. Logins are limited per account, so changing address does not help
- The public page never receives names. Names are erased a day after the visit

## Known limits

- **One server process.** Live rooms are kept in memory. Running several would need Postgres `LISTEN/NOTIFY`
  or Redis to pass changes between them.
- **The page has to stay open.** There are no SMS or push messages, so a phone with its screen off catches up
  when it wakes.
- **One login per shop**, shared by the staff, with no password reset yet.

## Built with

React, TypeScript, Vite, [Motion](https://motion.dev), [React Bits](https://reactbits.dev), Fastify, ws, Postgres and Zod.

The ticket, rolling numbers and switch in [`web/src/reactbits`](web/src/reactbits) are React Bits components under
[their own licence](web/src/reactbits/LICENSE.md).
