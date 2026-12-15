import { useState } from 'react'
import { useNavigate } from 'react-router'
import { send } from '../api.ts'

export function DemoButton() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function start() {
    setBusy(true)
    try {
      await send('POST', '/api/demo')
      navigate('/desk')
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <>
      <button className="button quiet" onClick={start} disabled={busy}>
        {busy ? 'Opening the sample salon' : 'Try a sample salon'}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
