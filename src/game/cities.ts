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
    countryShape: r.country_shape,
  }))
}

export async function loadCities(): Promise<City[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/cities.csv`)
  if (!res.ok) throw new Error(`Could not load the city list (HTTP ${res.status})`)
  return parseCities(await res.text())
}

/** Rounds 1-3: Europe, South America, the US and Canada. Rounds 4-5: everywhere else. */
export function isWesternPool(city: City): boolean {
  return city.continent === 'EU' || city.continent === 'SA' || ['US', 'CA'].includes(city.countryCode)
}
const WESTERN_ROUNDS = 3
const WORLD_ROUNDS = 2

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

/**
 * Draws a country first and then one of its cities, never repeating a country.
 * Countries are weighted by the square root of their city count; otherwise China,
 * with about 150 cities over a million, would dominate the last two rounds.
 */
export function draw(pool: City[], count: number, random: Random): City[] {
  const byCountry = new Map<string, City[]>()
  for (const c of pool) byCountry.set(c.countryCode, [...(byCountry.get(c.countryCode) ?? []), c])
  const picked: City[] = []
  while (picked.length < count && byCountry.size > 0) {
    const entries = [...byCountry]
    let r = random() * entries.reduce((sum, [, cities]) => sum + Math.sqrt(cities.length), 0)
    const [code, cities] = entries.find(([, cs]) => (r -= Math.sqrt(cs.length)) < 0) ?? entries.at(-1)!
    picked.push(cities[Math.floor(random() * cities.length)])
    byCountry.delete(code)
  }
  // Smaller cities are harder to place, so they come later.
  return picked.sort((a, b) => b.population - a.population)
}

export function pickCities(cities: City[], random: Random): City[] {
  return [
    ...draw(cities.filter(isWesternPool), WESTERN_ROUNDS, random),
    ...draw(cities.filter((c) => !isWesternPool(c)), WORLD_ROUNDS, random),
  ]
}
