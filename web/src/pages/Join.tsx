import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { PublicView } from '../../../server/views.ts'
import { send } from '../api.ts'
import { JoinForm } from '../components/JoinForm.tsx'
import { LinkNotice } from '../components/LinkNotice.tsx'
import Counter from '../reactbits/Counter.tsx'
import { formatWait, savedTicket } from '../format.ts'
import { useLive } from '../useLive.ts'

export default function Join() {
  const { slug = '' } = useParams()
  const navigate = useNavigate()
  const { view, link } = useLive<PublicView>(`/ws/shop/${slug}`)

  // Scanning the code again goes back to the ticket this phone already holds.
  useEffect(() => {
    const token = savedTicket.get(slug)
    if (token) navigate(`/t/${token}`, { replace: true })
  }, [slug, navigate])

  useEffect(() => {
    if (view) document.title = `Join the line at ${view.name}`
  }, [view?.name])

  if (link === 'missing') {
    return (
      <main className="message">
        <h1>This queue does not exist</h1>
        <p>The code may be out of date. Ask at the counter to be added to the line.</p>
      </main>
    )
  }
  if (!view) return <main className="message" aria-busy="true"><p>Opening the line</p></main>

  return (
    <div className="narrow">
      <main className="panel">
        <LinkNotice lost={link === 'lost'} />
        <h1>{view.name}</h1>
        {view.isOpen ? (
          <>
            <dl className="wait-now">
              <div>
                <dt>Waiting now</dt>
                <dd><Counter value={view.waiting} fontSize="1em" intro={false} /></dd>
              </div>
              <div>
                <dt>If you join now</dt>
                <dd>{formatWait(view.wait)}</dd>
              </div>
            </dl>
            <JoinForm
              services={view.services}
              button="Take a number"
              onJoin={async (person) => {
                const { token } = await send<{ token: string }>('POST', `/api/q/${slug}/join`, person)
                savedTicket.set(slug, token)
                navigate(`/t/${token}`, { state: { fresh: true } })
              }}
            />
            <p className="hint">Your name is shown only to staff, and is erased a day after your visit.</p>
          </>
        ) : (
          <p>The line is closed right now. This page will update when it opens.</p>
        )}
      </main>
    </div>
  )
}
