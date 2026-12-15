import { motion } from 'motion/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { DemoButton } from '../components/DemoButton.tsx'
import { Logo } from '../components/Logo.tsx'
import { TicketCard } from '../components/TicketCard.tsx'
import { formatWait } from '../format.ts'

const START = 4
const exampleWait = (ahead: number) => formatWait({ low: ahead * 5 * 60, high: (ahead * 8 + 2) * 60 })

export default function Home() {
  const [ahead, setAhead] = useState<number | null>(START)
  const callNext = () => setAhead(ahead === null ? START : ahead === 0 ? null : ahead - 1)

  return (
    <div className="home">
      <header className="bar">
        <Logo />
        <Link to="/login">Log in</Link>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <h1>Wait anywhere but the waiting room</h1>
            <p>
              Customers scan a code at your door, take a number and watch the line on their own phone. They come back when
              it’s their turn.
            </p>
            <div className="actions">
              <Link className="button" to="/signup">Set up your queue</Link>
              <DemoButton />
            </div>
          </div>

          <div className="hero-demo">
            <div className="slot">
              <motion.div
                className="slot-paper"
                initial={{ y: '-102%' }}
                animate={{ y: 0 }}
                transition={{ type: 'spring', stiffness: 60, damping: 15, delay: 0.25 }}
              >
                <TicketCard
                  shop="Kiran’s Salon"
                  number={47}
                  ahead={ahead}
                  wait={ahead === null ? '' : exampleWait(ahead)}
                  stub="An example ticket"
                  stubLabel="Example ticket stub"
                  disabled
                />
              </motion.div>
            </div>
            <button className="button" onClick={callNext}>
              {ahead === null ? 'Start again' : 'Call next'}
            </button>
            <p className="hint">Press it the way your staff would, and watch the customer’s ticket.</p>
          </div>
        </section>

        <section className="how">
          <h2>From the door to the chair</h2>
          <ol>
            <li>
              <h3>Put up the code</h3>
              <p>Print the poster Baari makes for you and stick it by the entrance.</p>
            </li>
            <li>
              <h3>Customers take a number</h3>
              <p>The code opens a page in their browser. There is no app to install and no account to make.</p>
            </li>
            <li>
              <h3>You press “Call next”</h3>
              <p>Every phone in the line updates at once, and the next person sees that it’s their turn.</p>
            </li>
          </ol>
        </section>

        <section className="learns">
          <h2>A wait time people can plan around</h2>
          <p>
            Most queues multiply the people ahead by an average. Baari learns how long each of your services really takes,
            checks how far along the current visits are, and plays the line forward 800 times. Customers see an honest
            range, such as 10–20 min, that tightens as their turn gets closer.
          </p>
        </section>
      </main>

      <footer className="foot">
        <p>Baari means “turn” in Hindi. Customer names are erased a day after the visit.</p>
        <a href="https://github.com/kavalihardhik2-rgb/baari">Source code on GitHub</a>
      </footer>
    </div>
  )
}
