import { formatArea, formatCount, formatKm } from '../game/format'
import type { RoundResult } from '../game/state'

function describe(r: RoundResult): string {
  if (r.guess.kind === 'point') return `${formatKm(r.distanceKm)} away`
  const area = formatArea(r.guess.region.areaKm2)
  return r.hit ? `Inside your ${area} area` : `${formatKm(r.distanceKm)} outside your ${area} area`
}

interface Props {
  result: RoundResult
  last: boolean
  onNext: () => void
}

export function ResultCard({ result, last, onNext }: Props) {
  const { city, score, multiplier } = result
  return (
    <section className="card" aria-live="polite">
      <div>
        <p className="card-city">
          {city.name}, {city.country}
          <small>{city.isCapital ? 'Capital · ' : ''}Population {formatCount(city.population)}</small>
        </p>
        <p>{describe(result)}</p>
      </div>
      <p className="card-score">
        {score * multiplier}
        <small>{score} × {multiplier}</small>
      </p>
      <button className="primary" onClick={onNext} autoFocus>{last ? 'See results' : 'Next city'}</button>
    </section>
  )
}
