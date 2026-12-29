import type { ReactNode } from 'react'
import { positionOf, radiusAt } from '../game/editor'
import { formatKm } from '../game/format'

const STEPS = 400

interface Props {
  /** Null until the circle has been placed. */
  radiusKm: number | null
  min: number
  max: number
  /** What the player needs to know while deciding. */
  children: ReactNode
  onRadius: (km: number) => void
  onConfirm: () => void
}

export function CirclePanel({ radiusKm, min, max, children, onRadius, onConfirm }: Props) {
  return (
    <div className="toolbar picker">
      {children}
      {radiusKm === null ? (
        <p>Tap the globe to place your circle</p>
      ) : (
        <>
          <label className="radius">
            Radius <output>{formatKm(radiusKm)}</output>
            <input
              type="range" min={0} max={STEPS} step="any" value={positionOf(radiusKm, min, max) * STEPS}
              aria-valuetext={formatKm(radiusKm)}
              onChange={(e) => onRadius(radiusAt(Number(e.target.value) / STEPS, min, max))}
            />
          </label>
          <button className="primary" onClick={onConfirm}>Confirm circle</button>
        </>
      )}
    </div>
  )
}
