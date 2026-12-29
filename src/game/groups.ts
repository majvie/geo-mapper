/** Groups of neighbouring cities, for the Encircle and Constellations modes. */
import { pickCities, type City, type Random } from './cities'
import { bearing, destination, distanceKm, enclosing, smallestCircle, type Circle, type LngLat } from './geo'

/** Closer than this, two cities are the same spot on a globe. */
const MIN_GAP_KM = 200
/** Keeps groups in large countries from being all Chinese or all American. */
const MAX_PER_COUNTRY = 2

/** Tries again until `make` succeeds. The limit only guards against an impossible rule. */
function retry<T>(make: () => T | null): T {
  for (let i = 0; i < 5000; i++) {
    const made = make()
    if (made) return made
  }
  throw new Error('No suitable group of cities')
}

const shuffle = <T,>(list: T[], random: Random): T[] =>
  list.map((x) => ({ x, order: random() })).sort((a, b) => a.order - b.order).map(({ x }) => x)

/** `count` cities within `reach` of the anchor, which is one of them. */
function neighbours(anchor: City, cities: City[], count: number, reach: number, random: Random): City[] | null {
  const group = [anchor]
  const near = cities.filter((c) => c !== anchor && distanceKm(c.location, anchor.location) <= reach)
  for (const c of shuffle(near, random)) {
    if (group.length === count) break
    if (group.some((g) => distanceKm(g.location, c.location) < MIN_GAP_KM)) continue
    if (group.filter((g) => g.countryCode === c.countryCode).length >= MAX_PER_COUNTRY) continue
    group.push(c)
  }
  return group.length === count ? group : null
}

const wellKnown = (cities: City[]) => cities.filter((c) => c.isCapital || c.population >= 1e6)

// --- Encircle ---

export interface CityGroup {
  include: City[]
  exclude: City[]
  /** The smallest circle that solves the round. */
  best: Circle
}

const GROUP_ROUNDS = [
  { include: 3, exclude: 0, reach: 1300 },
  { include: 4, exclude: 0, reach: 1800 },
  { include: 4, exclude: 1, reach: 2000 },
  { include: 4, exclude: 2, reach: 2500 },
  { include: 5, exclude: 2, reach: 3000 },
]
/** Cities to avoid lie outside the best circle, by enough that it can be drawn, but not far. */
const AVOID_FROM = 1.2
const AVOID_TO = 2

export function pickGroups(all: City[], random: Random): CityGroup[] {
  const cities = wellKnown(all)
  return GROUP_ROUNDS.map((rule, round) => retry(() => {
    const anchor = pickCities(cities, random)[round]
    const include = neighbours(anchor, cities, rule.include, rule.reach, random)
    if (!include) return null
    const best = smallestCircle(include.map((c) => c.location))
    if (best.radiusKm < 300) return null
    const around = shuffle(cities.filter((c) => {
      const km = distanceKm(c.location, best.center)
      return km >= Math.max(best.radiusKm * AVOID_FROM, best.radiusKm + 100) && km <= best.radiusKm * AVOID_TO
    }), random)
    const exclude: City[] = []
    for (const c of around) {
      if (exclude.length < rule.exclude && exclude.every((e) => e.countryCode !== c.countryCode)) exclude.push(c)
    }
    return exclude.length === rule.exclude ? { include: shuffle(include, random), exclude, best } : null
  }))
}

// --- Constellations ---

/** Where a formation is: its centre, how far it is turned, and how much it is enlarged. */
export interface Placement {
  center: LngLat
  rotation: number
  scale: number
}

export type Moves = 'move' | 'rotate' | 'resize'

export interface Formation {
  cities: City[]
  /** Each city as seen from the true centre, in the order of `cities`. */
  offsets: { direction: number; km: number }[]
  /** Which changes are needed: moving; also turning; also resizing. */
  moves: Moves
  start: Placement
}

const FORMATION_MOVES: Moves[] = ['move', 'rotate', 'rotate', 'resize', 'resize']
/** Distance from the centre to the farthest city. */
const FORMATION_KM = [600, 2200]

export function placed({ offsets }: Pick<Formation, 'offsets'>, { center, rotation, scale }: Placement): LngLat[] {
  return offsets.map((o) => destination(center, o.direction + rotation, o.km * scale))
}

export function pickFormations(all: City[], random: Random): Formation[] {
  const cities = wellKnown(all)
  const between = (a: number, b: number) => a + random() * (b - a)
  return FORMATION_MOVES.map((moves, round) => retry(() => {
    const anchor = pickCities(cities, random)[round]
    const three = neighbours(anchor, cities, 3, FORMATION_KM[1], random)
    if (!three) return null
    const { center } = enclosing(three.map((c) => c.location))
    const offsets = three.map((c) => ({ direction: bearing(center, c.location), km: distanceKm(center, c.location) }))
    const sizes = offsets.map((o) => o.km)
    const farthest = Math.max(...sizes)
    if (farthest < FORMATION_KM[0] || farthest > FORMATION_KM[1] || Math.min(...sizes) < farthest * 0.35) return null
    const away = destination(center, between(0, 360), between(3500, 7000))
    if (Math.abs(away[1]) > 45) return null
    const start: Placement = {
      center: away,
      rotation: moves === 'move' ? 0 : between(50, 310),
      scale: moves !== 'resize' ? 1 : random() < 0.5 ? between(0.5, 0.7) : between(1.4, 1.8),
    }
    return { cities: three, offsets, moves, start }
  }))
}
