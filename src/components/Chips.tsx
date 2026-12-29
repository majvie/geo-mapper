import type { City } from '../game/cities'

/** Country code to flag. Windows has no flags and shows the letters, which is fine too. */
const flag = (code: string) => String.fromCodePoint(...[...code].map((ch) => 0x1f1a5 + ch.charCodeAt(0)))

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
          {flag(city.countryCode)} {city.name}{note && <b> {note}</b>}
        </li>
      ))}
    </ul>
  )
}
