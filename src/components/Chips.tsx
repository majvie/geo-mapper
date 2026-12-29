import type { City } from '../game/cities'
import { Flag } from './Flag'

interface Props {
  title: string
  kind: 'in' | 'out' | 'plan'
  items: { city: City; note?: string; state?: 'done' | 'now' }[]
}

export function Chips({ title, kind, items }: Props) {
  return (
    <ul className={`chips chips-${kind}`} aria-label={title}>
      <li className="chips-title">{title}</li>
      {items.map(({ city, note, state }) => (
        <li key={city.id} className={state} title={city.country}>
          <Flag code={city.countryCode} /> {city.name}{note && <b> {note}</b>}
        </li>
      ))}
    </ul>
  )
}
