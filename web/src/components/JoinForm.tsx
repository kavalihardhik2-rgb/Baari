import { useState, type FormEvent } from 'react'

type Props = {
  services: { id: number; name: string }[]
  button: string
  onJoin: (person: { name: string; serviceId: number }) => Promise<void>
}

/** Used by customers on their phone and by staff adding a walk-in. */
export function JoinForm({ services, button, onJoin }: Props) {
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Falls back to the first service if the picked one was removed while the form was open.
  const serviceId = services.some((s) => s.id === picked) ? picked! : services[0].id

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onJoin({ name, serviceId })
      setName('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoComplete="given-name" />
      </label>
      {services.length > 1 && (
        <fieldset className="field">
          <legend>What is the visit for?</legend>
          <div className="choices">
            {services.map((s) => (
              <label key={s.id} className="choice">
                <input type="radio" name="service" checked={s.id === serviceId} onChange={() => setPicked(s.id)} />
                {s.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button" disabled={busy}>{button}</button>
    </form>
  )
}
