import type { ReactNode } from 'react'
import Counter from '../reactbits/Counter.tsx'
import TearTicket from '../reactbits/TearTicket.tsx'

type Props = {
  shop: string
  number: number
  /** People ahead, or null once it is this person's turn. */
  ahead: number | null
  wait: string
  stub: ReactNode
  stubLabel: string
  torn?: boolean
  onTear?: () => void
  disabled?: boolean
  rotate?: number
}

/** The paper ticket. Pink while waiting, yellow when it is your turn. */
export function TicketCard({ shop, number, ahead, wait, stub, stubLabel, torn = false, onTear, disabled, rotate = 0 }: Props) {
  const paper = ahead === null ? 'var(--call)' : 'var(--ticket)'
  return (
    <TearTicket
      orientation="vertical"
      width={320}
      height={460}
      stubSize={84}
      radius={10}
      holes={16}
      holeSize={7}
      notch={9}
      tiltMax={5}
      rotate={rotate}
      border={false}
      background={paper}
      color="var(--ink)"
      recenter={false}
      torn={torn}
      onTear={onTear}
      disabled={disabled}
      ariaLabel={stubLabel}
      stub={<div className="ticket-stub">{stub}</div>}
    >
      <div className="ticket">
        <p className="ticket-shop">{shop}</p>
        <p className="ticket-number">
          <span className="sr-only">Your number is </span>
          {number}
        </p>
        {ahead === null ? (
          <div className="ticket-turn">
            <strong>It’s your turn</strong>
            <span>Go to the counter now</span>
          </div>
        ) : (
          <div className="ticket-facts">
            <div>
              <strong>
                <Counter value={ahead} fontSize="1em" fontWeight="inherit" intro={false} />
              </strong>
              <span>ahead of you</span>
            </div>
            <div>
              <strong>{wait}</strong>
              <span>{wait === 'Any minute now' ? 'stay close by' : 'until your turn'}</span>
            </div>
          </div>
        )}
      </div>
    </TearTicket>
  )
}
