import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isWesternPool, parseCities, parseCsv, pickCities, seededRandom } from './cities'
import { distanceKm, greatCircle, nearestOnOutline, regionContains, regionFromStroke, type LngLat } from './geo'
import { classicScore, confidenceScore, insideScore, MAX_TOTAL } from './scoring'
import { advance, newGame, submitGuess, totalScore } from './state'

const cities = parseCities(readFileSync('public/data/cities.csv', 'utf8'))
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
  it('has no two cities with the same label', () => {
    expect(new Set(cities.map((c) => `${c.name}|${c.country}`)).size).toBe(cities.length)
  })
  it('reads quoted CSV fields', () => {
    expect(parseCsv('a,b\n"x, ""y""",2')).toEqual([{ a: 'x, "y"', b: '2' }])
  })
})

describe('city selection', () => {
  it('always gives 3 western then 2 other cities, all from different countries', () => {
    for (let s = 0; s < 500; s++) {
      const five = pickCities(cities, seededRandom(`s${s}`))
      expect(five.map(isWesternPool)).toEqual([true, true, true, false, false])
      expect(new Set(five.map((c) => c.countryCode)).size).toBe(5)
    }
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
  it('classic falls from 100 with distance', () => {
    expect([0, 1000, 5000, 20000].map(classicScore)).toEqual([100, 81, 34, 1])
    expect(MAX_TOTAL).toBe(1000)
  })
  it('confidence rewards small areas, always prefers a hit, and never drops straight to 0', () => {
    const area = (r: number) => Math.PI * r * r
    expect(insideScore(area(50))).toBeGreaterThan(insideScore(area(500)))
    for (const r of [50, 500, 2000]) expect(confidenceScore(area(r), 1)).toBeLessThan(insideScore(area(r)))
    expect(confidenceScore(area(300), 1000)).toBeGreaterThan(20)
    expect(confidenceScore(area(300), 1000)).toBeGreaterThan(confidenceScore(area(300), 3000))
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
    for (const sigma of [100, 300, 800]) {
      expect(best(sigma) / sigma).toBeGreaterThanOrEqual(1)
      expect(best(sigma) / sigma).toBeLessThanOrEqual(3)
    }
  })
})

describe('a full game', () => {
  it('scores 1000 for perfect taps', () => {
    let game = newGame('classic', cities, 'x')
    for (const c of game.cities) game = advance(submitGuess(game, { kind: 'point', point: c.location }))
    expect(game.phase).toBe('finished')
    expect(totalScore(game)).toBe(1000)
  })
})
