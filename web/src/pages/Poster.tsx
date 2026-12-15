import { QrCode } from '../components/QrCode.tsx'
import { joinUrl, useDesk } from './Desk.tsx'

export default function Poster() {
  const desk = useDesk()
  const url = joinUrl(desk.slug)
  return (
    <main className="poster-page">
      <div className="poster-tools">
        <button className="button" onClick={() => window.print()}>Print the poster</button>
        <p className="hint">Fits one A4 page. Put it by the door, where people can scan it before they sit down.</p>
      </div>
      <article className="poster">
        <p className="poster-shop">{desk.name}</p>
        <h1>Scan to take a number</h1>
        <QrCode url={url} />
        <p>See your wait on your phone and come back when it’s your turn. No app needed.</p>
        <p className="poster-url">{url.replace(/^https?:\/\//, '')}</p>
      </article>
    </main>
  )
}
