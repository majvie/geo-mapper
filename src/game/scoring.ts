/**
 * All scoring lives here. Every answer is worth 0-100 points; later rounds count
 * more. The reasoning behind the numbers is in docs/scoring.md.
 */
export const MAX_ROUND = 100
export const ROUND_MULTIPLIERS = [1, 1, 1, 2, 3] as const

/** Cities are not dots: anything this close is a bullseye. */
const BULLSEYE_KM = 25

// --- Location -------------------------------------------------------------

const DISTANCE_DECAY_KM = 2_000
/** Being in the right country or continent lifts a score, but never above the cap. */
const PLACE_FLOOR = { country: 25, continent: 10 } as const
const PLACE_CAP = 80

export type PlaceMatch = keyof typeof PLACE_FLOOR

export function distanceScore(distanceKm: number): number {
  return Math.round(MAX_ROUND * Math.exp(-Math.max(0, distanceKm - BULLSEYE_KM) / DISTANCE_DECAY_KM))
}

export function locationScore(distanceKm: number, match: PlaceMatch | null): number {
  const base = distanceScore(distanceKm)
  if (!match) return base
  const floor = PLACE_FLOOR[match]
  const lifted = floor + (base * (MAX_ROUND - floor)) / MAX_ROUND
  return Math.max(base, Math.round(Math.min(lifted, PLACE_CAP)))
}

// --- Population -----------------------------------------------------------

/** Within 10% counts as exact. Beyond that only the ratio matters. */
const EXACT_RATIO = 1.1
const POPULATION_DECAY = 0.6
const POPULATION_CURVE = 1.3

export function populationScore(guess: number, actual: number): number {
  const doublings = Math.max(0, Math.abs(Math.log2(guess / actual)) - Math.log2(EXACT_RATIO))
  return Math.round(MAX_ROUND * Math.exp(-POPULATION_DECAY * doublings ** POPULATION_CURVE))
}

// --- Confidence -----------------------------------------------------------

/** Region size is measured as the radius of an equally large circle. */
const SIZE_DECAY_KM = 1_100
/** Above 1: gentle for small regions, increasingly steep for large ones. */
const SIZE_CURVE = 1.2
const MISS_FACTOR = 0.8
/** Distance from the region's edge at which the remaining points have halved. */
const MISS_HALF_KM = 250

function sizeFactor(areaKm2: number): number {
  const radius = Math.max(0, Math.sqrt(areaKm2 / Math.PI) - BULLSEYE_KM)
  return Math.exp(-((radius / SIZE_DECAY_KM) ** SIZE_CURVE))
}

/** Points if the city is inside a region of this area. */
export function insideScore(areaKm2: number): number {
  return Math.round(MAX_ROUND * sizeFactor(areaKm2))
}

/** `distanceToEdgeKm` is 0 when the city is inside the region. */
export function confidenceScore(areaKm2: number, distanceToEdgeKm: number): number {
  if (distanceToEdgeKm <= 0) return insideScore(areaKm2)
  // Falls quickly at first and then ever more slowly, so a miss is rarely worth nothing.
  return Math.round((MAX_ROUND * sizeFactor(areaKm2) * MISS_FACTOR) / (1 + distanceToEdgeKm / MISS_HALF_KM))
}
