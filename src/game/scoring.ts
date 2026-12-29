/**
 * All scoring lives here. Each round is worth 0-100 points before its multiplier,
 * and the multipliers add up to 10, so a perfect game is 1000.
 */
export const ROUND_MULTIPLIERS = [1, 1, 2, 3, 3] as const
export const MAX_TOTAL = 100 * ROUND_MULTIPLIERS.reduce((a, b) => a + b, 0)

/** Classic: exponential decay, the same shape MapTap uses. 1000 km off is about 81. */
const CLASSIC_DECAY_KM = 16_250 / 3.5

export function classicScore(distanceKm: number): number {
  return Math.round(100 * Math.exp(-distanceKm / CLASSIC_DECAY_KM))
}

/** Confidence: how fast points fall as the region grows (by the radius of an equally large circle). */
const SIZE_DECAY_KM = 3_000
/** Missing the region immediately costs this share, so catching the city always pays. */
const MISS_FACTOR = 0.6
/** How fast points fall with distance from the region's edge. */
const MISS_DECAY_KM = 2_000

export function equivalentRadiusKm(areaKm2: number): number {
  return Math.sqrt(areaKm2 / Math.PI)
}

/** Points if the city is inside a region of this area. */
export function insideScore(areaKm2: number): number {
  return Math.round(100 * Math.exp(-equivalentRadiusKm(areaKm2) / SIZE_DECAY_KM))
}

/** `distanceToEdgeKm` is 0 when the city is inside the region. */
export function confidenceScore(areaKm2: number, distanceToEdgeKm: number): number {
  if (distanceToEdgeKm <= 0) return insideScore(areaKm2)
  const size = Math.exp(-equivalentRadiusKm(areaKm2) / SIZE_DECAY_KM)
  return Math.round(100 * size * MISS_FACTOR * Math.exp(-distanceToEdgeKm / MISS_DECAY_KM))
}
