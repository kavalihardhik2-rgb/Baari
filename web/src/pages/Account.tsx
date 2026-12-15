import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { send } from '../api.ts'
import { Logo } from '../components/Logo.tsx'

export default function Account({ mode }: { mode: 'signup' | 'login' }) {
  const signup = mode === 'signup'
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await send('POST', `/api/${mode}`, Object.fromEntries(new FormData(event.currentTarget)))
      navigate(signup ? '/desk/settings' : '/desk')
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="narrow">
      <header className="bar"><Logo /></header>
      <main className="panel">
        <h1>{signup ? 'Set up your queue' : 'Log in'}</h1>
        <form className="form" onSubmit={submit}>
          {signup && (
            <label className="field">
              Shop or clinic name
              <input name="name" required maxLength={60} autoComplete="organization" />
            </label>
          )}
          <label className="field">
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label className="field">
            Password
            <input
              name="password"
              type="password"
              required
              minLength={signup ? 8 : undefined}
              autoComplete={signup ? 'new-password' : 'current-password'}
            />
            {signup && <small>At least 8 characters. Your staff will share this login.</small>}
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button" disabled={busy}>{signup ? 'Set up your queue' : 'Log in'}</button>
        </form>
        <p className="swap">
          {signup ? <>Already set up? <Link to="/login">Log in</Link></> : <>New here? <Link to="/signup">Set up your queue</Link></>}
        </p>
      </main>
    </div>
  )
}
