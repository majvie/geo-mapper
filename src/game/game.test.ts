import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Feature } from './atlas'
import { isElsewhere, isWesternPool, parseCities, parseCsv, pickCities, seededRandom } from './cities'
import { distanceKm, greatCircle, nearestOnOutline, regionContains, regionFromStroke, type LngLat } from './geo'
import { readCountries } from './countries'
import { confidenceScore, distanceScore, locationScore, insideScore, populationScore } from './scoring'
import { populationAt, populationRange } from './population'
import { shareText, whatsAppUrl } from './share'
import { advance, newGame, submitGuess, totalScore, type Guess, type Mode } from './state'

const cities = parseCities(readFileSync('public/data/cities.csv', 'utf8'))
const features: Feature[] = JSON.parse(readFileSync('public/data/atlas.json', 'utf8'))
const countries = readCountries(JSON.parse(readFileSync('node_modules/world-atlas/countries-50m.json', 'utf8')), cities)
const PARIS: LngLat = [2.3522, 48.8566]
const LONDON: LngLat = [-0.1276, 51.5072]

/** Points on a circle; `turns` > 1 overshoots the start like a real hand does. */
function circle([lng, lat]: LngLat, radiusDeg: number, turns = 1, n = 90): LngLat[] {
  return Array.from({ length: Math.round(n * turns) }, (_, i) => {
    const a = (-2 * Math.PI * i) / n
    const r = radiusDeg * (1 - (0.03 * i) / n)
    return [lng + (r * Math.cos(a)) / Math.cos((lat * Math.PI) / 180), lat + r * Math.sin(a)]
  })
}

describe('dataset', () => {
  it('has unique ids, valid coordinates and one capital per country', () => {
    expect(new Set(cities.map((c) => c.id)).size).toBe(cities.length)
    for (const c of cities) {
      expect(Math.abs(c.location[0])).toBeLessThanOrEqual(180)
      expect(Math.abs(c.location[1])).toBeLessThanOrEqual(90)
      expect(c.name && c.country).toBeTruthy()
      expect(c.population).toBeGreaterThan(0)
    }
    const capitals = cities.filter((c) => c.isCapital).map((c) => c.countryCode)
    expect(capitals.length).toBe(197)
    expect(new Set(capitals).size).toBe(197)
  })
  it('follows the population rules', () => {
    for (const code of new Set(cities.map((c) => c.countryCode))) {
      const own = cities.filter((c) => c.countryCode === code)
      const hasMillion = own.some((c) => c.population >= 1e6)
      const others = own.filter((c) => c.population < 1e6 && !c.isCapital)
      if (hasMillion) expect(others).toEqual([])
      else expect(others.length).toBeLessThanOrEqual(5)
      for (const c of others) expect(c.population).toBeGreaterThanOrEqual(50_000)
    }
  })
  it('has up-to-date populations for the city itself', () => {
    const between = (name: string, country: string, low: number, high: number) => {
      const p = cities.find((c) => c.name === name && c.country === country)!.population
      expect(p, name).toBeGreaterThan(low)
      expect(p, name).toBeLessThan(high)
    }
    between('Vienna', 'Austria', 2.0e6, 2.1e6)
    between('Linyi', 'China', 2e6, 4e6) // not the prefecture's 11 million
    between('Luxembourg', 'Luxembourg', 1.2e5, 1.6e5) // not the whole country
    between('Brussels', 'Belgium', 1.2e6, 1.3e6) // not only the central municipality
    const dated = cities.filter((c) => c.populationYear !== null)
    expect(dated.length / cities.length).toBeGreaterThan(0.9)
    for (const c of dated) expect(c.populationYear).toBeLessThanOrEqual(2026)
  })
  it('never gives two cities of one name the same population', () => {
    const keys = cities.map((c) => `${c.name.replace(/ \(.*/, '')}|${c.country}|${c.population}`)
    expect(new Set(keys).size).toBe(cities.length)
  })
  it('has no two cities with the same label', () => {
    expect(new Set(cities.map((c) => `${c.name}|${c.country}`)).size).toBe(cities.length)
  })
  it('reads quoted CSV fields', () => {
    expect(parseCsv('a,b\n"x, ""y""",2')).toEqual([{ a: 'x, "y"', b: '2' }])
  })
})

describe('city selection', () => {
  const games = Array.from({ length: 500 }, (_, s) => pickCities(cities, seededRandom(`s${s}`)))
  it('gets harder: three well-known western cities, a known one, then a lesser-known one', () => {
    for (const five of games) {
      expect(five.slice(0, 3).every((c) => isWesternPool(c) && c.level === 1)).toBe(true)
      expect(five[3].level === 2 || (five[3].level === 1 && isElsewhere(five[3]))).toBe(true)
      expect(five[4].level).toBe(3)
      expect(new Set(five.map((c) => c.countryCode)).size).toBe(5)
    }
  })
  it('varies, without letting one country or obscure cities take over', () => {
    for (const round of [0, 3, 4]) {
      const count = new Map<string, number>()
      for (const five of games) count.set(five[round].countryCode, (count.get(five[round].countryCode) ?? 0) + 1)
      expect(count.size).toBeGreaterThan(10)
      expect(Math.max(...count.values())).toBeLessThan(games.length * 0.25)
    }
  })
  it('grades cities sensibly', () => {
    const level = (name: string) => cities.find((c) => c.name === name)!.level
    for (const name of ['Paris', 'London', 'Rome', 'New York City', 'Tokyo', 'Cairo']) expect(level(name), name).toBe(1)
    for (const name of ['Linyi', 'Xinyang', 'Yongzhou']) expect(level(name), name).toBe(3)
  })
  it('repeats for the same seed', () => {
    const ids = (seed: string) => pickCities(cities, seededRandom(seed)).map((c) => c.id)
    expect(ids('2026-12-29')).toEqual(ids('2026-12-29'))
    expect(ids('2026-12-29')).not.toEqual(ids('2026-12-30'))
  })
})

describe('geometry', () => {
  it('measures great-circle distance, also across the date line', () => {
    expect(distanceKm(PARIS, LONDON)).toBeCloseTo(343.5, 0)
    expect(distanceKm([179.5, 0], [-179.5, 0])).toBeCloseTo(111.2, 0)
  })
  it('draws lines across the date line without a jump', () => {
    const line = greatCircle([139.7, 35.7], [-122.4, 37.8])
    for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][0] - line[i - 1][0])).toBeLessThan(10)
  })
  it.each<[string, LngLat]>([['Paris', PARIS], ['Fiji (date line)', [179.9, -17]], ['the North Pole', [0, 88]]])(
    'handles a loop around %s', (_, center) => {
      const ring: LngLat[] = _ === 'the North Pole'
        ? Array.from({ length: 60 }, (_, i) => [i * 6 - 180, 80])
        : circle(center, 5)
      const region = regionFromStroke(ring)!
      expect(regionContains(region, center)).toBe(true)
      expect(regionContains(region, [center[0], center[1] - 20])).toBe(false)
    })
  it('computes area on the sphere', () => {
    // Cap above 80°N: 2πR²(1 - sin 80°)
    const cap = regionFromStroke(Array.from({ length: 360 }, (_, i) => [i - 180, 80]))!
    expect(cap.areaKm2 / (2 * Math.PI * 6371.0088 ** 2 * (1 - Math.sin((80 * Math.PI) / 180)))).toBeCloseTo(1, 2)
  })
  it('trims an overshooting stroke without changing the area much', () => {
    const exact = regionFromStroke(circle(PARIS, 5))!.areaKm2
    const messy = regionFromStroke([...circle(PARIS, 5), ...circle(PARIS, 5.3, 0.15)])!
    expect(messy.areaKm2 / exact).toBeGreaterThan(0.95)
    expect(messy.areaKm2 / exact).toBeLessThan(1.05)
    expect(regionContains(messy, PARIS)).toBe(true)
  })
  it('works in either drawing direction and rejects empty strokes', () => {
    const ring = circle(PARIS, 5)
    expect(regionFromStroke([...ring].reverse())!.areaKm2).toBeCloseTo(regionFromStroke(ring)!.areaKm2, 3)
    expect(regionFromStroke([PARIS, PARIS, PARIS])).toBeNull()
    expect(regionFromStroke([PARIS])).toBeNull()
  })
  it('measures distance to an edge, not just to its corners', () => {
    const square = regionFromStroke([[-10, -10], [10, -10], [10, 10], [-10, 10]])!
    expect(nearestOnOutline(square, [20, 0]).km).toBeCloseTo(1112, -1)
  })
})

describe('scoring', () => {
  it('location: bullseye, then a steady fall', () => {
    expect([0, 25, 500, 1000, 2000, 5000].map(distanceScore)).toEqual([100, 100, 79, 61, 37, 8])
  })
  it('location: the right country or continent helps, but never lowers a score or passes the cap', () => {
    expect(locationScore(15000, 'country')).toBe(25)
    expect(locationScore(15000, 'continent')).toBe(10)
    expect(locationScore(300, 'country')).toBe(87)
    for (let d = 0; d < 15000; d += 50) {
      expect(locationScore(d, 'country')).toBeGreaterThanOrEqual(locationScore(d, 'continent'))
      expect(locationScore(d, 'continent')).toBeGreaterThanOrEqual(distanceScore(d))
      expect(locationScore(d, 'country')).toBeGreaterThanOrEqual(locationScore(d + 50, 'country'))
      if (distanceScore(d) < 80) expect(locationScore(d, 'country')).toBeLessThanOrEqual(80)
    }
  })
  it('confidence rewards small areas, always prefers a hit, and never drops straight to 0', () => {
    const area = (r: number) => Math.PI * r * r
    expect(insideScore(area(50))).toBeGreaterThan(insideScore(area(500)))
    for (const r of [50, 500, 2000]) expect(confidenceScore(area(r), 1)).toBeLessThan(insideScore(area(r)))
    expect(confidenceScore(area(300), 1000)).toBeGreaterThan(10)
    expect(confidenceScore(area(300), 1000)).toBeGreaterThan(confidenceScore(area(300), 3000))
  })
  it('makes very large areas nearly worthless', () => {
    expect(insideScore(357_000)).toBeGreaterThan(75) // Germany
    expect(insideScore(5e6)).toBeLessThan(35)
    expect(insideScore(30e6)).toBeLessThan(6) // Africa
  })
  it('scores population by ratio, equally for too high and too low', () => {
    expect(populationScore(1e6, 1e6)).toBe(100)
    expect(populationScore(1.09e6, 1e6)).toBe(100)
    expect(populationScore(2e6, 1e6)).toBe(61)
    expect(populationScore(5e5, 1e6)).toBe(61)
    expect(populationScore(1e7, 1e6)).toBe(7)
  })
  it('makes honest confidence the best strategy', () => {
    // For a player whose guesses are off by a typical `sigma`, find the best circle radius.
    const random = seededRandom('strategy')
    const best = (sigma: number) => {
      const misses = Array.from({ length: 4000 }, () => sigma * Math.sqrt(-2 * Math.log(1 - random())))
      const radii = [0.05, 0.5, 1, 1.5, 2, 2.5, 3, 4, 6].map((k) => k * sigma)
      const mean = (r: number) => misses.reduce((s, d) => s + confidenceScore(Math.PI * r * r, d - r), 0) / misses.length
      return radii.reduce((a, b) => (mean(b) > mean(a) ? b : a))
    }
    for (const sigma of [100, 300, 600]) {
      expect(best(sigma) / sigma).toBeGreaterThanOrEqual(1)
      expect(best(sigma) / sigma).toBeLessThanOrEqual(3)
    }
  })
})

describe('country lookup', () => {
  const find = (name: string) => cities.find((c) => c.name === name)!
  it('recognises country, continent and neither', () => {
    expect(countries.match([5.4, 43.4], find('Paris'))).toBe('country')
    expect(countries.match([13.4, 52.5], find('Paris'))).toBe('continent')
    expect(countries.match([116.4, 39.9], find('Paris'))).toBeNull()
    expect(countries.match([-40, 30], find('Paris'))).toBeNull() // ocean
    expect(countries.match([-175, 66.5], find('Moscow'))).toBe('country') // past the date line
    expect(countries.match([20.9, 42.4], find('Pristina'))).toBe('country')
  })
  it('knows the shape of almost every country', () => {
    // Coastal pins can fall just outside the simplified outlines, so nudge around them.
    const near = (c: (typeof cities)[number]) => [0, 0.1, 0.25].some((d) =>
      [[d, 0], [-d, 0], [0, d], [0, -d]].some(([x, y]) =>
        countries.match([c.location[0] + x, c.location[1] + y], c) === 'country'))
    const missing = cities.filter((c) => c.isCapital && !near(c)).map((c) => c.country)
    // Too small to be drawn, so they have no bonus. A tap that close scores high anyway.
    expect(missing.sort()).toEqual(['Kiribati', 'Monaco', 'Nauru', 'Tuvalu', 'Vatican'])
  })
})

describe('population slider', () => {
  const range = populationRange(cities)
  it('covers every city with round end points', () => {
    expect(range).toEqual({ min: 300, max: 22_000_000 })
    expect(populationAt(0, range)).toBe(300)
    expect(populationAt(1, range)).toBe(22_000_000)
  })
  it('rises steadily and can get close to any city', () => {
    const values = Array.from({ length: 401 }, (_, i) => populationAt(i / 400, range))
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThanOrEqual(values[i - 1])
    for (const c of cities) {
      expect(Math.max(...values.map((v) => populationScore(v, c.population)))).toBeGreaterThanOrEqual(96)
    }
  })
})

describe('a full game', () => {
  const play = (mode: Mode, guess: (c: (typeof cities)[number]) => Guess) => {
    let game = newGame(mode, cities, features, 'x')
    for (const t of game.tasks) if (t.kind === 'city') game = advance(submitGuess(game, guess(t.city), countries.match))
    return game
  }
  it('scores 800 for perfect answers', () => {
    const classic = play('classic', (c) => ({ kind: 'point', point: c.location }))
    expect(classic.phase).toBe('finished')
    expect(totalScore(classic)).toBe(800)
    expect(totalScore(play('population', (c) => ({ kind: 'population', point: c.location, population: c.population })))).toBe(800)
  })
  it('shares scores without spoilers, and only links to a public address', () => {
    const game = play('classic', (c) => ({ kind: 'point', point: c.location }))
    const local = shareText(game, 'http://192.168.1.5:5173/')
    expect(local).toContain('Total: 800/800')
    expect(local).not.toContain('http')
    for (const t of game.tasks) if (t.kind === 'city') expect(local).not.toContain(t.city.name)
    expect(shareText(game, 'https://me.github.io/geo/?x=1')).toContain('https://me.github.io/geo/?mode=classic&seed=x')
    expect(new URL(whatsAppUrl(local)).searchParams.get('text')).toBe(local)
  })
})
