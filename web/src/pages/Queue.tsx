import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { DeskTicket } from '../../../server/views.ts'
import { send } from '../api.ts'
import { JoinForm } from '../components/JoinForm.tsx'
import { QrCode } from '../components/QrCode.tsx'
import { formatWait, people } from '../format.ts'
import Counter from '../reactbits/Counter.tsx'
import SquishSwitch from '../reactbits/SquishSwitch.tsx'
import { joinUrl, useDesk } from './Desk.tsx'

const SPRING = { type: 'spring', stiffness: 380, damping: 34 } as const

export default function Queue() {
  const desk = useDesk()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const now = useNow()
  const since = (t: DeskTicket) => Math.max(0, Math.floor((now - Date.parse(t.since)) / 60_000))

  async function run(method: 'POST' | 'PUT', url: string, body?: object) {
    setBusy(true)
    setError('')
    try {
      await send(method, url, body)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const act = (t: DeskTicket, action: string) => run('POST', `/api/desk/tickets/${t.id}/${action}`)
  const { stats } = desk

  return (
    <main className="queue">
      <div className="queue-head">
        <h1>{desk.name}</h1>
        <SquishSwitch
          checked={desk.isOpen}
          onChange={(isOpen) => run('PUT', '/api/desk/open', { isOpen })}
          label={desk.isOpen ? 'Open to new customers' : 'Closed to new customers'}
          trackColor="#a9bfb6"
          trackOnColor="#0c3b2e"
          thumbColor="#ffffff"
          thumbOnColor="#ffffff"
          width={58}
          height={32}
        />
      </div>

      <div className="queue-main">
        <section className="serving" aria-label="Now serving">
          <h2>Now serving</h2>
          {desk.serving.length === 0 && (
            <p className="empty">
              {desk.waiting.length > 0 ? `Nobody yet. ${people(desk.waiting.length)} waiting to be called.` : 'Nobody yet.'}
            </p>
          )}
          <ul className="serving-list">
            <AnimatePresence initial={false} mode="popLayout">
              {desk.serving.map((t) => (
                <motion.li
                  key={t.id}
                  layout
                  className="serving-card"
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94 }}
                  transition={SPRING}
                >
                  <span className="serving-number">{t.number}</span>
                  <div className="who">
                    <strong>{t.name}</strong>
                    <span>{t.service}, {since(t) === 0 ? 'just called' : `${since(t)} min so far`}</span>
                  </div>
                  <div className="serving-actions">
                    <button className="button" disabled={busy} onClick={() => act(t, 'finish')}>Finish</button>
                    <button className="button quiet" disabled={busy} onClick={() => act(t, 'no-show')}>No-show</button>
                    <button className="text-button" disabled={busy} onClick={() => act(t, 'put-back')}>Undo call</button>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="call">
            <button
              className="button big"
              disabled={busy || desk.waiting.length === 0}
              onClick={() => run('POST', '/api/desk/next')}
            >
              {desk.waiting[0] ? `Call next: ${desk.waiting[0].number}, ${desk.waiting[0].name}` : 'Nobody to call'}
            </button>
          </div>
        </section>

        <section aria-label="Waiting">
          <h2>Waiting <Counter value={desk.waiting.length} fontSize="1em" intro={false} /></h2>
          {desk.waiting.length === 0 ? (
            <p className="empty">The line is empty. Customers appear here as soon as they scan your code.</p>
          ) : (
            <ol className="line">
              <AnimatePresence initial={false}>
                {desk.waiting.map((t) => (
                  <motion.li
                    key={t.id}
                    layout="position"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={SPRING}
                  >
                    <div className="line-row">
                      <span className="stub-number">{t.number}</span>
                      <div className="who">
                        <strong>{t.name}</strong>
                        <span>{t.service}, waiting {since(t)} min</span>
                      </div>
                      <span className="line-wait">{formatWait(t.wait)}</span>
                      <button
                        className="text-button"
                        disabled={busy}
                        aria-label={`Remove ${t.name} from the line`}
                        onClick={() => act(t, 'remove')}
                      >
                        Remove
                      </button>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ol>
          )}
        </section>
      </div>

      <aside className="queue-side">
        <section className="scan">
          <QrCode url={joinUrl(desk.slug)} />
          <div>
            <h2>Scan to join</h2>
            <p>
              {desk.isDemo
                ? 'This is a sample salon. Scan with your phone to join as a customer, then call yourself from here. It is deleted after a day.'
                : 'Customers scan this to take a number.'}
            </p>
            <p>
              <a href={joinUrl(desk.slug)} target="_blank" rel="noreferrer">Open the customer page</a>
              {' or '}
              <Link to="/desk/poster">print the poster</Link>
            </p>
          </div>
        </section>

        <section>
          <h2>Add a walk-in</h2>
          <JoinForm
            services={desk.services}
            button="Add to the line"
            onJoin={(person) => send('POST', '/api/desk/tickets', person).then(() => {})}
          />
        </section>

        <section>
          <h2>Last 24 hours</h2>
          <dl className="stats">
            <div><dt>People served</dt><dd><Counter value={stats.served} fontSize="1em" /></dd></div>
            <div><dt>Average wait</dt><dd><Counter value={stats.avgWaitMinutes} suffix=" min" fontSize="1em" /></dd></div>
            {stats.predicted > 0 && (
              <div>
                <dt>Called within the time we told them</dt>
                <dd>{stats.onTime} of {stats.predicted}</dd>
              </div>
            )}
          </dl>
        </section>
      </aside>
    </main>
  )
}

function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
