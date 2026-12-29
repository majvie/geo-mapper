import type { City } from './cities'

export interface PopulationRange {
  min: number
  max: number
}

function roundTo(value: number, digits: number, round: (x: number) => number): number {
  const unit = 10 ** (Math.floor(Math.log10(value)) + 1 - digits)
  return round(value / unit) * unit
}

/** Round numbers just below the smallest and just above the largest city. */
export function populationRange(cities: City[]): PopulationRange {
  const all = cities.map((c) => c.population)
  return { min: roundTo(Math.min(...all), 1, Math.floor), max: roundTo(Math.max(...all), 2, Math.ceil) }
}

/**
 * Slider position (0-1) to population. The scale is logarithmic: every step
 * multiplies by the same amount, so small towns and megacities are equally easy to set.
 */
export function populationAt(position: number, { min, max }: PopulationRange): number {
  if (position <= 0) return min
  if (position >= 1) return max
  return Math.min(max, roundTo(min * (max / min) ** position, 2, Math.round))
}
