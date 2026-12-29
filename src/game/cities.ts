import type { LngLat } from './geo'

export interface City {
  id: string
  name: string
  country: string
  countryCode: string
  continent: string
  location: LngLat
  population: number
  /** Year of the population figure, or null if unknown. */
  populationYear: number | null
  isCapital: boolean
  /** How well known it is: 1 (most people), 2 (many) or 3 (few). */
  level: number
  /** Daily Wikipedia readers, which decides how often it appears within its level. */
  fame: number
  /** Id of the country in the border map. */
  countryShape: string
}

/** Minimal CSV reader that understands quoted fields. */
export function parseCsv(text: string): Record<string, string>[] {
  const [header, ...lines] = text.trim().split(/\r?\n/).map(splitLine)
  return lines.map((cells) => Object.fromEntries(header.map((key, i) => [key, cells[i] ?? ''])))
}

function splitLine(line: string): string[] {
  const cells = ['']
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"' && quoted && line[i + 1] === '"') cells[cells.length - 1] += line[++i]
    else if (ch === '"') quoted = !quoted
    else if (ch === ',' && !quoted) cells.push('')
    else cells[cells.length - 1] += ch
  }
  return cells
}

export function parseCities(csv: string): City[] {
  return parseCsv(csv).map((r) => ({
    id: r.id,
    name: r.name,
    country: r.country,
    countryCode: r.country_code,
    continent: r.continent,
    location: [Number(r.lng), Number(r.lat)],
    population: Number(r.population),
    populationYear: r.population_year ? Number(r.population_year) : null,
    isCapital: r.is_capital === '1',
    level: Number(r.level),
    fame: Number(r.fame),
    countryShape: r.country_shape,
  }))
}

export async function loadCities(): Promise<City[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/cities.csv`)
  if (!res.ok) throw new Error(`Could not load the city list (HTTP ${res.status})`)
  return parseCities(await res.text())
}

/** Rounds 1-3 are in Europe, South America, the US and Canada. */
export function isWesternPool(city: City): boolean {
  return city.continent === 'EU' || city.continent === 'SA' || ['US', 'CA'].includes(city.countryCode)
}
export const isElsewhere = (city: City) => !isWesternPool(city)

export type Random = () => number

/** Seeded random numbers: the same seed always gives the same game. */
export function seededRandom(seed: string): Random {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Below 1, so that New York does not show up ten times as often as Oslo. */
export const FAME_POWER = 0.5

/** Picks one item, with a chance in proportion to its weight. */
export function pickWeighted<T>(pool: T[], weight: (item: T) => number, random: Random): T {
  let r = random() * pool.reduce((sum, x) => sum + weight(x), 0)
  return pool.find((x) => (r -= weight(x)) < 0) ?? pool.at(-1)!
}

/**
 * Draws cities from different countries, the better known ones more often. Countries with
 * many cities are held back; otherwise China and India would dominate.
 */
export function draw(pool: City[], count: number, random: Random, taken: City[] = []): City[] {
  const picked: City[] = []
  const perCountry = new Map<string, number>()
  for (const c of pool) perCountry.set(c.countryCode, (perCountry.get(c.countryCode) ?? 0) + 1)
  while (picked.length < count) {
    const open = pool.filter((c) => ![...taken, ...picked].some((p) => p.countryCode === c.countryCode))
    if (!open.length) break
    const weight = (c: City) => c.fame ** FAME_POWER / Math.sqrt(perCountry.get(c.countryCode)!)
    picked.push(pickWeighted(open, weight, random))
  }
  return picked
}

/**
 * The harder the city, the more it counts: rounds 1-3 (x1) are well-known western cities,
 * round 4 (x2) is a known city elsewhere or a less obvious western one, and round 5 (x3) a
 * lesser-known one anywhere. The levels are explained in docs/difficulty.md.
 */
export function pickCities(cities: City[], random: Random): City[] {
  const easy = draw(cities.filter((c) => isWesternPool(c) && c.level === 1), 3, random).sort((a, b) => b.fame - a.fame)
  const medium = draw(cities.filter((c) => c.level === 2 || (c.level === 1 && isElsewhere(c))), 1, random, easy)
  const hard = draw(cities.filter((c) => c.level === 3), 1, random, [...easy, ...medium])
  return [...easy, ...medium, ...hard]
}
