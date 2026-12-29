import type { ReactNode } from 'react'
import { KIND_LABELS } from '../game/atlas'
import { formatArea, formatCount, formatKm, formatPercent } from '../game/format'
import { distanceKm as cityDistance } from '../game/geo'
import { sentence } from '../game/reveal'
import { INTRUDER_PENALTY } from '../game/scoring'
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

function details({ task, guess, hit, distanceKm, gaps, parts, wrong, overlap }: RoundResult): ReactNode {
  if (task.kind === 'group' && guess.kind === 'circle') {
    const { include, exclude } = task.group
    const caught = include.filter((c) => !wrong!.includes(c.id)).length
    const kept = exclude.filter((c) => !wrong!.includes(c.id)).length
    return (
      <>
        <p>Overlap with your {formatKm(guess.circle.radiusKm)} circle:<b> {formatPercent(overlap!)}</b></p>
        <p>{caught} of {include.length} cities inside</p>
        {kept < exclude.length && (
          <p className="penalty">
            {exclude.length - kept} should be outside: −{formatPercent(INTRUDER_PENALTY * (exclude.length - kept))}
          </p>
        )}
      </>
    )
  }
  if (task.kind === 'formation') {
    const { cities } = task.formation
    const swapped = cities.filter((_, i) => cities.some((c) => cityDistance(gaps[i].from, c.location) < gaps[i].km))
    return (
      <>
        <p>Overlap:<b> {formatPercent(overlap!)}</b></p>
        <p>{cities.map((c, i) => `${c.name} ${formatKm(gaps[i].km)}`).join(' · ')}</p>
        {swapped.length > 0 && (
          <p className="penalty">Closer to another city’s place: {swapped.map((c) => c.name).join(', ')}</p>
        )}
      </>
    )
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
