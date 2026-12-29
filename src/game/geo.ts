/** Spherical geometry helpers. Points are [longitude, latitude] in degrees, distances in km. */
export type LngLat = [number, number]
type Vec3 = [number, number, number]
type Vec2 = [number, number]

export const EARTH_RADIUS_KM = 6371.0088
const RAD = Math.PI / 180

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const normalize = (v: Vec3): Vec3 => {
  const n = Math.hypot(...v) || 1
  return [v[0] / n, v[1] / n, v[2] / n]
}
const angle = (a: Vec3, b: Vec3) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b))

function toVec([lng, lat]: LngLat): Vec3 {
  const c = Math.cos(lat * RAD)
  return [c * Math.cos(lng * RAD), c * Math.sin(lng * RAD), Math.sin(lat * RAD)]
}
function toLngLat(v: Vec3): LngLat {
  return [Math.atan2(v[1], v[0]) / RAD, Math.asin(clamp(v[2], -1, 1)) / RAD]
}

/** Great-circle distance. */
export function distanceKm(a: LngLat, b: LngLat): number {
  return angle(toVec(a), toVec(b)) * EARTH_RADIUS_KM
}

/** Shifts longitudes by full turns so consecutive points never jump across the date line. */
export function unwrap(points: LngLat[]): LngLat[] {
  const out: LngLat[] = []
  for (const [lng, lat] of points) {
    const prev = out.at(-1)
    out.push([prev ? lng - 360 * Math.round((lng - prev[0]) / 360) : lng, lat])
  }
  return out
}

/** Points along the shortest path between two places, ready to draw. */
export function greatCircle(a: LngLat, b: LngLat, steps = 96): LngLat[] {
  const va = toVec(a)
  const vb = toVec(b)
  const w = angle(va, vb)
  if (w < 1e-9) return [a, b]
  // Exactly opposite points have no unique shortest path.
  if (Math.PI - w < 1e-6) return unwrap([a, b])
  return unwrap(
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps
      const p = Math.sin((1 - t) * w) / Math.sin(w)
      const q = Math.sin(t * w) / Math.sin(w)
      return toLngLat([p * va[0] + q * vb[0], p * va[1] + q * vb[1], p * va[2] + q * vb[2]])
    }),
  )
}

/** Centre of a set of points and the angular radius (radians) that contains them. */
export function enclosing(points: LngLat[]): { center: LngLat; radius: number } {
  const vs = points.map(toVec)
  const c = normalize(vs.reduce<Vec3>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]))
  return { center: toLngLat(c), radius: Math.max(...vs.map((v) => angle(c, v))) }
}

/**
 * Lambert azimuthal equal-area projection around `center`, in km. Areas on this
 * plane equal areas on the globe, so ordinary planar polygon maths applies.
 */
function equalArea(center: LngLat) {
  const c = toVec(center)
  const east: Vec3 = [-Math.sin(center[0] * RAD), Math.cos(center[0] * RAD), 0]
  const north = cross(c, east)
  return (p: LngLat): Vec2 => {
    const v = toVec(p)
    const k = EARTH_RADIUS_KM * Math.sqrt(2 / Math.max(1 + dot(c, v), 1e-12))
    return [k * dot(east, v), k * dot(north, v)]
  }
}

function signedArea(ring: Vec2[]): number {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    sum += x1 * y2 - x2 * y1
  }
  return sum / 2
}

function pointInRing([x, y]: Vec2, ring: Vec2[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** First pair of non-adjacent edges of a closed ring that cross each other. */
function findCrossing(ring: Vec2[]): [number, number] | null {
  const n = ring.length
  const side = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  for (let i = 0; i < n - 2; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const [a, b, c, d] = [ring[i], ring[i + 1], ring[j], ring[(j + 1) % n]]
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return [i, j]
    }
  }
  return null
}

export interface Region {
  /** Simple (non-crossing) outline without a repeated closing point. */
  ring: LngLat[]
  areaKm2: number
}

/**
 * Turns a freehand stroke into a clean region. Where the stroke crosses itself
 * (typically by overshooting the start) only the larger loop is kept, so the
 * outline on screen is exactly the one that gets scored.
 * Returns null if the stroke does not enclose anything.
 */
export function regionFromStroke(stroke: LngLat[]): Region | null {
  if (stroke.length < 3) return null
  const project = equalArea(enclosing(stroke).center)
  let points = stroke.map((p) => ({ p, xy: project(p) }))
  const area = (pts: typeof points) => Math.abs(signedArea(pts.map((q) => q.xy)))

  for (;;) {
    const hit = findCrossing(points.map((q) => q.xy))
    if (!hit) break
    const [i, j] = hit
    const loop = points.slice(i + 1, j + 1)
    const rest = [...points.slice(0, i + 1), ...points.slice(j + 1)]
    points = area(loop) >= area(rest) ? loop : rest
  }
  const areaKm2 = area(points)
  if (points.length < 3 || areaKm2 < 1) return null
  return { ring: points.map((q) => q.p), areaKm2 }
}

export function regionContains(region: Region, point: LngLat): boolean {
  const project = equalArea(enclosing(region.ring).center)
  return pointInRing(project(point), region.ring.map(project))
}

/** Closest point on the region's outline, and the distance to it. */
export function nearestOnOutline(region: Region, point: LngLat): { point: LngLat; km: number } {
  const p = toVec(point)
  const ring = region.ring.map(toVec)
  let best = ring[0]
  let bestAngle = Infinity
  const consider = (v: Vec3) => {
    const d = angle(p, v)
    if (d < bestAngle) [best, bestAngle] = [v, d]
  }
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]
    consider(a)
    const normal = cross(a, b)
    if (Math.hypot(...normal) < 1e-12) return
    const n = normalize(normal)
    const k = dot(p, n)
    const foot = normalize([p[0] - k * n[0], p[1] - k * n[1], p[2] - k * n[2]])
    if (dot(cross(n, a), foot) >= 0 && dot(cross(b, n), foot) >= 0) consider(foot)
  })
  return { point: toLngLat(best), km: bestAngle * EARTH_RADIUS_KM }
}
