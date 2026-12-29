import { formatArea, formatCount, formatKm } from '../game/format'
import type { RoundResult } from '../game/state'

function describe({ guess, hit, distanceKm }: RoundResult): string {
  if (guess.kind !== 'region') return `${formatKm(distanceKm)} away`
  const area = formatArea(guess.region.areaKm2)
  return hit ? `Inside your ${area} area` : `${formatKm(distanceKm)} outside your ${area} area`
}

interface Props {
  result: RoundResult
  last: boolean
  onNext: () => void
}

export function ResultCard({ result, last, onNext }: Props) {
  const { city, guess, score, multiplier, bonus, parts } = result
  return (
    <section className="card" aria-live="polite">
      <div>
        <p className="card-city">
          {city.name}, {city.country}
          <small>
            {city.isCapital ? 'Capital · ' : ''}Population {formatCount(city.population)}
            {city.populationYear && ` (${city.populationYear})`}
          </small>
        </p>
        <p>{describe(result)}{parts && <b> {parts.location}</b>}</p>
        {bonus && <p className="bonus">Right {bonus.match}: +{bonus.points} included</p>}
        {guess.kind === 'population' && parts && (
          <p>You guessed {formatCount(guess.population)} people<b> {parts.population}</b></p>
        )}
      </div>
      <p className="card-score">
        {score * multiplier}
        <small>{multiplier > 1 ? `${score} × ${multiplier}` : 'of 100'}</small>
      </p>
      <button className="primary" onClick={onNext} autoFocus>{last ? 'See results' : 'Next city'}</button>
    </section>
  )
}
