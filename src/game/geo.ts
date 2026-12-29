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
 * Like `enclosing`, but centred on the middle of the extent instead of the average, so a
 * detailed outline does not outweigh a single pin. Moves ever smaller steps towards the
 * farthest point.
 */
export function framing(points: LngLat[]): { center: LngLat; radius: number } {
  const vs = points.map(toVec)
  let c = toVec(enclosing(points).center)
  const farthest = () => vs.reduce((a, b) => (dot(c, b) < dot(c, a) ? b : a))
  for (let i = 2; i < 100; i++) {
    const f = farthest()
    c = normalize([c[0] + (f[0] - c[0]) / i, c[1] + (f[1] - c[1]) / i, c[2] + (f[2] - c[2]) / i])
  }
  return { center: toLngLat(c), radius: angle(c, farthest()) }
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

/** Even-odd rule on plain coordinates; further rings cut holes. */
export function insideRings(point: Vec2, rings: Vec2[][]): boolean {
  return rings.reduce((inside, ring) => inside !== pointInRing(point, ring), false)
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
  return nearestOnLine([...region.ring, region.ring[0]], point)
}

/** Closest point on a line, which may be a single point, and the distance to it. */
export function nearestOnLine(line: LngLat[], point: LngLat): { point: LngLat; km: number } {
  const p = toVec(point)
  const ring = line.map(toVec)
  let best = ring[0]
  let bestAngle = Infinity
  const consider = (v: Vec3) => {
    const d = angle(p, v)
    if (d < bestAngle) [best, bestAngle] = [v, d]
  }
  ring.forEach((a, i) => {
    const b = ring[i + 1]
    consider(a)
    if (!b) return
    const normal = cross(a, b)
    if (Math.hypot(...normal) < 1e-12) return
    const n = normalize(normal)
    const k = dot(p, n)
    const foot = normalize([p[0] - k * n[0], p[1] - k * n[1], p[2] - k * n[2]])
    if (dot(cross(n, a), foot) >= 0 && dot(cross(b, n), foot) >= 0) consider(foot)
  })
  return { point: toLngLat(best), km: bestAngle * EARTH_RADIUS_KM }
}

/** Initial compass direction from one place to another, in degrees clockwise from north. */
export function bearing(from: LngLat, to: LngLat): number {
  const [a, b] = [from[1] * RAD, to[1] * RAD]
  const d = (to[0] - from[0]) * RAD
  return Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / RAD
}

/** The place reached by travelling `km` in a compass direction. */
export function destination(from: LngLat, direction: number, km: number): LngLat {
  const [lat, t, d] = [from[1] * RAD, direction * RAD, km / EARTH_RADIUS_KM]
  const lat2 = Math.asin(clamp(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(t), -1, 1))
  const lng = from[0] + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(lat2)) / RAD
  return [((((lng + 180) % 360) + 360) % 360) - 180, lat2 / RAD]
}

export interface Circle {
  center: LngLat
  radiusKm: number
}

export function circleRing({ center, radiusKm }: Circle, steps = 120): LngLat[] {
  return Array.from({ length: steps }, (_, i) => destination(center, (360 * i) / steps, radiusKm))
}

/**
 * The smallest circle around a handful of places. It always has either two of them at
 * opposite ends or three on its edge, so trying every pair and triple finds it exactly.
 */
export function smallestCircle(points: LngLat[]): Circle {
  const vs = points.map(toVec)
  const centers: Vec3[] = []
  vs.forEach((a, i) => vs.slice(i + 1).forEach((b, j) => {
    centers.push(normalize([a[0] + b[0], a[1] + b[1], a[2] + b[2]]))
    for (const c of vs.slice(i + j + 2)) {
      const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])
      if (Math.hypot(...n) < 1e-12) continue
      const m = normalize(n)
      centers.push(dot(m, a) >= 0 ? m : [-m[0], -m[1], -m[2]])
    }
  }))
  let best: Circle = { center: points[0], radiusKm: vs.length > 1 ? Infinity : 0 }
  for (const c of centers) {
    const radiusKm = Math.max(...vs.map((v) => angle(c, v))) * EARTH_RADIUS_KM
    if (radiusKm < best.radiusKm) best = { center: toLngLat(c), radiusKm }
  }
  return best
}

/** Area of a convex outline on a sphere of radius 1; positive if it runs counter-clockwise. */
function sphericalArea(ring: Vec3[]): number {
  let sum = 0
  for (let i = 1; i < ring.length - 1; i++) {
    const [a, b, c] = [ring[0], ring[i], ring[i + 1]]
    sum += 2 * Math.atan2(dot(a, cross(b, c)), 1 + dot(a, b) + dot(b, c) + dot(c, a))
  }
  return sum
}

/**
 * Intersection over union of two convex outlines: 1 if they are the same, 0 if they do
 * not touch. Works on the sphere itself, by cutting one outline along each edge of the other.
 */
export function overlap(a: LngLat[], b: LngLat[]): number {
  const counterClockwise = (ring: LngLat[]) => {
    const vs = ring.map(toVec)
    return sphericalArea(vs) < 0 ? vs.reverse() : vs
  }
  const [first, second] = [counterClockwise(a), counterClockwise(b)]
  let common = first
  second.forEach((from, i) => {
    const inward = cross(from, second[(i + 1) % second.length])
    const cut: Vec3[] = []
    common.forEach((p, j) => {
      const q = common[(j + 1) % common.length]
      const [dp, dq] = [dot(inward, p), dot(inward, q)]
      if (dp >= 0) cut.push(p)
      if (dp >= 0 !== dq >= 0) {
        const t = dp / (dp - dq)
        cut.push(normalize([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])]))
      }
    })
    common = cut
  })
  const shared = common.length < 3 ? 0 : sphericalArea(common)
  return clamp(shared / (sphericalArea(first) + sphericalArea(second) - shared), 0, 1)
}
