import { useState, type FormEvent } from 'react'
import { send } from '../api.ts'
import { useDesk } from './Desk.tsx'

type Row = { key: number; id?: number; name: string; minutes: string }
let nextKey = 0

export default function Settings() {
  const desk = useDesk()
  const [name, setName] = useState(desk.name)
  const [staff, setStaff] = useState(String(desk.staff))
  const [rows, setRows] = useState<Row[]>(() =>
    desk.services.map((s) => ({ key: nextKey++, id: s.id, name: s.name, minutes: String(s.minutes) })),
  )
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState('')

  const edit = (key: number, change: Partial<Row>) => {
    setStatus('idle')
    setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    try {
      const services = rows.map(({ id, name, minutes }) => ({ id, name, minutes: Number(minutes) }))
      const saved = await send<{ services: { id: number }[] }>('PUT', '/api/desk/settings', { name, staff: Number(staff), services })
      // New rows get their ids now, so saving a second time does not add them twice.
      setRows(rows.map((r, i) => ({ ...r, id: saved.services[i].id })))
      setStatus('saved')
    } catch (err) {
      setError((err as Error).message)
      setStatus('idle')
    }
  }

  return (
    <main className="panel wide">
      <h1>Settings</h1>
      <form className="form" onSubmit={submit}>
        <label className="field">
          Shop or clinic name
          <input value={name} required maxLength={60} onChange={(e) => { setName(e.target.value); setStatus('idle') }} />
        </label>
        <label className="field">
          People serving at the same time
          <input
            className="short"
            type="number"
            min={1}
            max={20}
            required
            value={staff}
            onChange={(e) => { setStaff(e.target.value); setStatus('idle') }}
          />
          <small>Count the chairs or rooms in use. The wait time depends on it.</small>
        </label>
        <fieldset className="field">
          <legend>Services</legend>
          <small>Enter your best guess for the minutes. Baari adjusts them as you finish visits.</small>
          {rows.map((r) => (
            <div className="service-row" key={r.key}>
              <input
                aria-label="Service name"
                value={r.name}
                required
                maxLength={40}
                placeholder="Haircut"
                onChange={(e) => edit(r.key, { name: e.target.value })}
              />
              <label className="minutes">
                <input
                  type="number"
                  min={1}
                  max={240}
                  required
                  aria-label={`Minutes for ${r.name || 'this service'}`}
                  value={r.minutes}
                  onChange={(e) => edit(r.key, { minutes: e.target.value })}
                />
                min
              </label>
              <button
                type="button"
                className="text-button"
                disabled={rows.length === 1}
                aria-label={`Remove ${r.name || 'this service'}`}
                onClick={() => { setRows(rows.filter((x) => x.key !== r.key)); setStatus('idle') }}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className="button quiet"
            disabled={rows.length >= 20}
            onClick={() => { setRows([...rows, { key: nextKey++, name: '', minutes: '15' }]); setStatus('idle') }}
          >
            Add a service
          </button>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button className="button" disabled={status === 'saving'}>Save settings</button>
          <span role="status">{status === 'saved' && 'Settings saved'}</span>
        </div>
      </form>
    </main>
  )
}
