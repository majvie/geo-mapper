import { useState } from 'react'
import { formatCount } from '../game/format'
import { populationAt, type PopulationRange } from '../game/population'

const STEPS = 400

interface Props {
  range: PopulationRange
  onConfirm: (population: number) => void
}

export function PopulationPicker({ range, onConfirm }: Props) {
  const [position, setPosition] = useState(STEPS / 2)
  const population = populationAt(position / STEPS, range)
  return (
    <div className="toolbar picker">
      <label htmlFor="population">How many people live there?</label>
      <output htmlFor="population">{formatCount(population)}</output>
      <input
        id="population" type="range" min={0} max={STEPS} value={position}
        aria-valuetext={formatCount(population)}
        onChange={(e) => setPosition(Number(e.target.value))}
      />
      <div className="ends">
        <span>{formatCount(range.min)}</span>
        <span>{formatCount(range.max)}</span>
      </div>
      <button className="primary" onClick={() => onConfirm(population)}>Confirm guess</button>
      <small>Tap the globe again to move your pin</small>
    </div>
  )
}
