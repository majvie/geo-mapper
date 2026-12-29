/** All scoring lives here. Every round is worth 0-100 points. */
export const MAX_ROUND = 100

/** Classic: exponential decay, the same shape MapTap uses. 1000 km off is about 81. */
const CLASSIC_DECAY_KM = 16_250 / 3.5

export function classicScore(distanceKm: number): number {
  return Math.round(MAX_ROUND * Math.exp(-distanceKm / CLASSIC_DECAY_KM))
}

/**
 * Population: only the ratio between guess and truth matters. Twice or half the
 * real number is about 61, ten times too high or low about 19.
 */
const POPULATION_DECAY = 0.5

export function populationScore(guess: number, actual: number): number {
  return Math.round(MAX_ROUND * Math.exp(-POPULATION_DECAY * Math.abs(Math.log2(guess / actual))))
}

/** Confidence: how fast points fall as the region grows (by the radius of an equally large circle). */
const SIZE_DECAY_KM = 1_000
/** Missing the region immediately costs this share, so catching the city always pays. */
const MISS_FACTOR = 0.5
/** Distance from the region's edge at which the remaining points have halved. */
const MISS_HALF_KM = 500

function sizeFactor(areaKm2: number): number {
  return Math.exp(-Math.sqrt(areaKm2 / Math.PI) / SIZE_DECAY_KM)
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
