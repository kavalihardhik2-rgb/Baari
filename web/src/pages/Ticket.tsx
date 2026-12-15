import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import type { TicketView } from '../../../server/views.ts'
import { send } from '../api.ts'
import { LinkNotice } from '../components/LinkNotice.tsx'
import { TicketCard } from '../components/TicketCard.tsx'
import { formatWait, people, savedTicket } from '../format.ts'
import { useLive } from '../useLive.ts'

const ENDED = {
  done: { title: 'All done', text: 'Thanks for waiting with us.' },
  no_show: { title: 'We missed you', text: 'Your number was called, but nobody came to the counter. Ask the staff, or take a new number.' },
  left: { title: 'You’re out of the line', text: 'Your place has gone to the next person.' },
}

export default function Ticket() {
  const { token = '' } = useParams()
  const fresh = Boolean(useLocation().state?.fresh)
  const { view, link } = useLive<TicketView>(`/ws/ticket/${token}`)
  const [torn, setTorn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const status = view?.status
  const ahead = view?.status === 'waiting' ? view.ahead : null
  const ended = status === 'done' || status === 'no_show' || status === 'left'

  useEffect(() => {
    if (view && ended) savedTicket.clear(view.slug)
    if (status === 'serving') navigator.vibrate?.([300, 150, 300, 150, 300])
    if (status !== 'waiting') setTorn(false)
  }, [status])

  useEffect(() => {
    document.title = status === 'serving' ? 'It’s your turn' : ahead === null ? 'Your ticket' : ahead === 0 ? 'You’re next' : `${ahead} ahead of you`
  }, [status, ahead])

  if (link === 'missing') {
    return (
      <main className="message">
        <h1>This ticket does not exist</h1>
        <p>Scan the code at the shop again to take a new number.</p>
      </main>
    )
  }
  if (!view) return <main className="message" aria-busy="true"><p>Finding your ticket</p></main>

  if (view.status === 'done' || view.status === 'no_show' || view.status === 'left') {
    return (
      <main className="message">
        <h1>{ENDED[view.status].title}</h1>
        <p>{ENDED[view.status].text}</p>
        <Link className="button" to={`/q/${view.slug}`}>Take a new number</Link>
      </main>
    )
  }

  async function leaveLine() {
    setBusy(true)
    setError('')
    try {
      await send('POST', `/api/t/${token}/leave`)
    } catch (err) {
      setError((err as Error).message)
      setTorn(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="ticket-page" data-called={view.status === 'serving' ? '' : undefined}>
      <LinkNotice lost={link === 'lost'} />
      <p className="sr-only" role="status">
        {view.status === 'waiting' ? `${people(view.ahead)} ahead of you.` : 'It is your turn. Go to the counter now.'}
      </p>

      <div className="slot">
        <motion.div
          className="slot-paper"
          initial={fresh ? { y: '-102%' } : false}
          animate={{ y: 0 }}
          transition={{ type: 'spring', stiffness: 60, damping: 15 }}
        >
          <TicketCard
            shop={view.shopName}
            number={view.number}
            ahead={ahead}
            wait={view.status === 'waiting' ? formatWait(view.wait) : ''}
            stub={view.status === 'waiting' ? 'Tear here to leave the line' : `See you inside, ${view.name}`}
            stubLabel="Leave the line"
            torn={torn}
            onTear={() => setTorn(true)}
            disabled={view.status !== 'waiting'}
          />
        </motion.div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {torn ? (
        <div className="confirm" role="alertdialog" aria-labelledby="leave-title">
          <p id="leave-title">Leave the line? You will lose your place.</p>
          <div className="actions">
            <button className="button" autoFocus onClick={() => setTorn(false)} disabled={busy}>Keep my place</button>
            <button className="button danger" onClick={leaveLine} disabled={busy}>Leave the line</button>
          </div>
        </div>
      ) : (
        <div className="ticket-notes">
          {view.status === 'waiting' && view.nowServing.length > 0 && (
            <p>Now serving <strong>{view.nowServing.join(', ')}</strong></p>
          )}
          {view.status === 'waiting' && <p className="hint">Keep this page open. It updates by itself.</p>}
        </div>
      )}
    </main>
  )
}
