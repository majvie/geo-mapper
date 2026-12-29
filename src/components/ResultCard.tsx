import type { ReactNode } from 'react'
import { KIND_LABELS } from '../game/atlas'
import { formatArea, formatCount, formatKm } from '../game/format'
import { sentence } from '../game/reveal'
import { distanceScore } from '../game/scoring'
import type { RoundResult } from '../game/state'

function heading({ task }: RoundResult): ReactNode {
  switch (task.kind) {
    case 'city': {
      const { city } = task
      return (
        <>
          {city.name}, {city.country}
          <small>
            {city.isCapital ? 'Capital · ' : ''}Population {formatCount(city.population)}
            {city.populationYear && ` (${city.populationYear})`}
          </small>
        </>
      )
    }
    case 'feature':
      return <>{sentence(task.feature.name)}<small>{sentence(KIND_LABELS[task.feature.kind])} · {task.feature.hint}</small></>
    case 'group':
      return <>Smallest possible circle<small>{formatKm(task.group.best.radiusKm)} radius, shown in green</small></>
    case 'formation':
      return <>{task.formation.cities.map((c) => c.name).join(', ')}</>
  }
}

function details({ task, guess, hit, distanceKm, gaps, parts, wrong }: RoundResult): ReactNode {
  if (task.kind === 'group' && guess.kind === 'circle') {
    const { include, exclude } = task.group
    const caught = include.filter((c) => !wrong!.includes(c.id)).length
    const kept = exclude.filter((c) => !wrong!.includes(c.id)).length
    return (
      <>
        <p>{caught} of {include.length} inside{exclude.length > 0 && `, ${kept} of ${exclude.length} kept out`}</p>
        <p>Your radius: {formatKm(guess.circle.radiusKm)}</p>
      </>
    )
  }
  if (task.kind === 'formation') {
    return task.formation.cities.map((c, i) => (
      <p key={c.id}>{c.name}: {formatKm(gaps[i].km)} away<b> {distanceScore(gaps[i].km)}</b></p>
    ))
  }
  if (task.kind === 'feature') return <p>{hit ? 'You hit it' : `${formatKm(distanceKm)} away`}</p>
  if (guess.kind === 'region' || guess.kind === 'circle') {
    const area = guess.kind === 'region' ? `${formatArea(guess.region.areaKm2)} area` : `${formatKm(guess.circle.radiusKm)} circle`
    return <p>{hit ? `Inside your ${area}` : `${formatKm(distanceKm)} outside your ${area}`}</p>
  }
  return (
    <>
      <p>{formatKm(distanceKm)} away{parts && <b> {parts.location}</b>}</p>
      {guess.kind === 'population' && parts && (
        <p>You guessed {formatCount(guess.population)} people<b> {parts.population}</b></p>
      )}
    </>
  )
}

interface Props {
  result: RoundResult
  last: boolean
  onNext: () => void
}

export function ResultCard({ result, last, onNext }: Props) {
  const { score, multiplier, bonus } = result
  return (
    <section className="card" aria-live="polite">
      <div>
        <p className="card-city">{heading(result)}</p>
        {details(result)}
        {bonus && <p className="bonus">Right {bonus.match}: +{bonus.points} included</p>}
      </div>
      <p className="card-score">
        {score * multiplier}
        <small>{multiplier > 1 ? `${score} × ${multiplier}` : 'of 100'}</small>
      </p>
      <button className="primary" onClick={onNext} autoFocus>{last ? 'See results' : 'Next round'}</button>
    </section>
  )
}
