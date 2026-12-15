import { useEffect } from 'react'
import { Navigate, NavLink, Outlet, useNavigate, useOutletContext } from 'react-router'
import type { DeskView } from '../../../server/views.ts'
import { send } from '../api.ts'
import { LinkNotice } from '../components/LinkNotice.tsx'
import { Logo } from '../components/Logo.tsx'
import { useLive } from '../useLive.ts'

export const useDesk = () => useOutletContext<DeskView>()
export const joinUrl = (slug: string) => `${location.origin}/q/${slug}`

/** Frame around the staff screens. Holds the one live connection they share. */
export default function Desk() {
  const navigate = useNavigate()
  const { view, link } = useLive<DeskView>('/ws/desk')

  useEffect(() => {
    if (view) document.title = `${view.name} – ${view.waiting.length} waiting`
  }, [view])

  if (link === 'signed-out') return <Navigate to="/login" replace />
  if (link === 'missing') return <Navigate to="/" replace />
  if (!view) return <main className="message" aria-busy="true"><p>Opening your queue</p></main>

  return (
    <div className="desk">
      <header className="bar">
        <Logo />
        <nav>
          <NavLink to="/desk" end>Queue</NavLink>
          <NavLink to="/desk/poster">Poster</NavLink>
          <NavLink to="/desk/settings">Settings</NavLink>
        </nav>
        <button
          className="text-button"
          onClick={() => send('POST', '/api/logout').catch(() => {}).then(() => navigate('/'))}
        >
          Log out
        </button>
      </header>
      <LinkNotice lost={link === 'lost'} />
      <Outlet context={view} />
    </div>
  )
}
