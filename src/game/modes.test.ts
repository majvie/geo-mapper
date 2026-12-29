import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { nearestOnFeature, pickAtlas, ROUND_LEVELS, type Feature } from './atlas'
import { parseCities, seededRandom } from './cities'
import { circleEditor, dragCircle, dragFormation, positionOf, radiusAt } from './editor'
import { bearing, circleRing, destination, distanceKm, framing, overlap, smallestCircle, type LngLat } from './geo'
import { pickFormations, pickGroups, placed } from './groups'
import { revealOf } from './reveal'
import { budgetScore, encircleScore, formationScore, MIN_RADIUS_KM } from './scoring'
import {
  advance, largestRadius, newGame, radiusLeft, submitGuess, totalScore, type Game, type Guess, type Mode, type Task,
} from './state'

const cities = parseCities(readFileSync('public/data/cities.csv', 'utf8'))
const features: Feature[] = JSON.parse(readFileSync('public/data/atlas.json', 'utf8'))
const feature = (id: string) => features.find((f) => f.id === id)!
const seeds = Array.from({ length: 150 }, (_, i) => `s${i}`)

function play(mode: Mode, seed: string, answer: (task: Task, game: Game) => Guess): Game {
  let game = newGame(mode, cities, features, seed)
  while (game.phase !== 'finished') {
    game = submitGuess(game, answer(game.tasks[game.results.length], game), () => null)
    revealOf(game.results.at(-1)!) // must cope with every kind of answer
    game = advance(game)
  }
  return game
}

describe('circles', () => {
  it('travels a distance in a direction and back, also across the date line', () => {
    for (const from of [[2, 48], [179, -17], [-70, 65]] as LngLat[]) {
      const to = destination(from, 77, 900)
      expect(distanceKm(from, to)).toBeCloseTo(900, 3)
      expect(bearing(from, to)).toBeCloseTo(77, 3)
    }
    for (const p of circleRing({ center: [10, 50], radiusKm: 700 })) expect(distanceKm([10, 50], p)).toBeCloseTo(700, 3)
  })
  it('finds the smallest circle', () => {
    const random = seededRandom('circles')
    for (let i = 0; i < 60; i++) {
      const middle: LngLat = [random() * 360 - 180, random() * 140 - 70]
      const points = Array.from({ length: 5 }, () => destination(middle, random() * 360, random() * 2000))
      const best = smallestCircle(points)
      const needed = (center: LngLat) => Math.max(...points.map((p) => distanceKm(center, p)))
      expect(needed(best.center)).toBeCloseTo(best.radiusKm, 3)
      for (let d = 0; d < 360; d += 15) {
        for (const km of [2, 50, 400]) expect(needed(destination(best.center, d, km))).toBeGreaterThan(best.radiusKm)
      }
    }
  })
  it('frames an outline and a far pin evenly', () => {
    const pin: LngLat = [60, 20]
    const { center, radius } = framing([...circleRing({ center: [0, 20], radiusKm: 500 }), pin])
    expect(distanceKm(center, pin) / (radius * 6371)).toBeGreaterThan(0.97)
    expect(distanceKm(center, [0, 20]) + 500).toBeLessThan(radius * 6371 * 1.03)
  })
  it('drags the edge to resize within limits, and the centre to move', () => {
    const c = { center: [10, 50] as LngLat, radiusKm: 500, handle: 90 }
    const wider = dragCircle(c, 'edge', destination(c.center, 180, 800), 25, 5000)
    expect(wider.radiusKm).toBeCloseTo(800, 3)
    expect(distanceKm(circleEditor(wider).handles[1].at, destination(c.center, 180, 800))).toBeLessThan(0.01)
    expect(dragCircle(c, 'edge', destination(c.center, 0, 800), 25, 600).radiusKm).toBe(600)
    expect(dragCircle(c, 'center', [0, 0], 25, 600)).toEqual({ ...c, center: [0, 0] })
    expect(radiusAt(positionOf(640, 25, 4000), 25, 4000)).toBeCloseTo(640, 6)
  })
})

describe('overlap', () => {
  const circle = (center: LngLat, radiusKm: number) => circleRing({ center, radiusKm })
  it('is 1 for the same shape, 0 for separate ones, and symmetric', () => {
    for (const center of [[10, 50], [179, 10], [0, 80]] as LngLat[]) {
      const a = circle(center, 800)
      const b = circle(destination(center, 60, 500), 1000)
      expect(overlap(a, a)).toBeCloseTo(1, 6)
      expect(overlap(a, [...a].reverse())).toBeCloseTo(1, 6)
      expect(overlap(a, b)).toBeCloseTo(overlap(b, a), 6)
      expect(overlap(a, circle(destination(center, 60, 1900), 1000))).toBe(0)
    }
  })
  it('matches the area ratio of nested circles and a sampled estimate', () => {
    expect(overlap(circle([5, 5], 500), circle([5, 5], 1000))).toBeCloseTo(0.25, 2)
    const triangle: LngLat[] = [[0, 0], [12, 1], [5, 10]]
    const other: LngLat[] = [[3, 2], [14, 4], [4, 13]]
    const inside = ([x, y]: LngLat, t: LngLat[]) => t.every(([ax, ay], i) => {
      const [bx, by] = t[(i + 1) % 3]
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0
    })
    let [both, any] = [0, 0]
    for (let x = 0; x < 15; x += 0.05) for (let y = 0; y < 14; y += 0.05) {
      const [p, q] = [inside([x, y], triangle), inside([x, y], other)]
      if (p && q) both++
      if (p || q) any++
    }
    expect(overlap(triangle, other)).toBeCloseTo(both / any, 1)
  })
})

describe('budget', () => {
  it('falls smoothly with the size of the circle and the distance to its edge', () => {
    expect([25, 100, 300, 600, 1000].map((r) => budgetScore(r, 0))).toEqual([100, 96, 83, 63, 42])
    expect(budgetScore(300, 0) - budgetScore(300, 10)).toBeLessThanOrEqual(2) // no cliff at the edge
    expect(budgetScore(300, 500)).toBeLessThan(budgetScore(300, 100))
  })
  it('makes a circle about as large as the doubt the best choice', () => {
    const random = seededRandom('strategy')
    for (const sigma of [150, 300, 500]) {
      const misses = Array.from({ length: 4000 }, () => sigma * Math.sqrt(-2 * Math.log(1 - random())))
      const radii = [0.1, 0.5, 1, 1.5, 2, 3, 4].map((k) => k * sigma)
      const mean = (r: number) => misses.reduce((sum, d) => sum + budgetScore(r, d - r), 0) / misses.length
      const best = radii.reduce((a, b) => (mean(b) > mean(a) ? b : a)) / sigma
      expect(best).toBeGreaterThanOrEqual(0.5)
      expect(best).toBeLessThanOrEqual(2)
    }
  })
  it('never lets the circles add up to more than the budget, and always leaves room for the last one', () => {
    const game = play('budget', 'x', (_, g) => ({ kind: 'circle', circle: { center: [0, 0], radiusKm: largestRadius(g) } }))
    expect(radiusLeft(game)).toBeCloseTo(0, 6)
    const last = game.results[4].guess
    expect(last.kind === 'circle' && last.circle.radiusKm).toBeCloseTo(MIN_RADIUS_KM, 6)
  })
})

describe('encircle', () => {
  const games = seeds.map((s) => pickGroups(cities, seededRandom(s)))
  it('makes rounds that can be solved with 100 points', () => {
    for (const groups of games) {
      expect(groups.map((g) => [g.include.length, g.exclude.length])).toEqual([[3, 0], [4, 0], [4, 1], [4, 2], [5, 2]])
      for (const { include, exclude, best } of groups) {
        const all = [...include, ...exclude]
        expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
        for (const c of include) expect(distanceKm(c.location, best.center)).toBeLessThanOrEqual(best.radiusKm + 0.001)
        for (const c of exclude) expect(distanceKm(c.location, best.center)).toBeGreaterThan(best.radiusKm * 1.15)
        expect(best.radiusKm).toBeLessThan(3000)
      }
    }
  })
  it('scores the overlap, minus 10% per city that should be outside', () => {
    expect([1, 0.9, 0.45, 0].map((iou) => encircleScore(iou, 0))).toEqual([100, 100, 50, 0])
    expect(encircleScore(1, 1)).toBe(90)
    expect(encircleScore(1, 2)).toBe(80)
  })
})

describe('atlas', () => {
  it('has plenty of features of several kinds at every level', () => {
    expect(new Set(features.map((f) => f.id)).size).toBe(features.length)
    for (const f of features) expect(f.fame).toBeGreaterThan(0)
    for (const level of ROUND_LEVELS) {
      const own = features.filter((f) => f.level === level)
      expect(own.length).toBeGreaterThan(40)
      expect(new Set(own.map((f) => f.kind)).size).toBeGreaterThanOrEqual(6)
    }
    const level = (id: string) => feature(id).level
    expect([level('river-nile'), level('range-alps'), level('desert-sahara')]).toEqual([1, 1, 1])
    expect([level('river-limpopo'), level('sea-banda-sea'), level('mountain-ras-dashen')]).toEqual([3, 3, 3])
  })
  it('varies from day to day, with famous features more often', () => {
    const games = Array.from({ length: 1000 }, (_, i) => pickAtlas(features, seededRandom(`v${i}`)))
    for (const round of [0, 3, 4]) {
      const count = new Map<string, number>()
      for (const g of games) count.set(g[round].id, (count.get(g[round].id) ?? 0) + 1)
      expect(count.size).toBeGreaterThan(35)
      expect(Math.max(...count.values())).toBeLessThan(100)
    }
  })
  it('measures to the nearest part of a river, and counts anywhere inside an area as a hit', () => {
    const km = (id: string, p: LngLat) => nearestOnFeature(feature(id), p).km
    expect(km('river-nile', [31.2, 30.05])).toBeLessThan(25) // Cairo
    expect(km('river-nile', [32.5, 15.65])).toBeLessThan(25) // Khartoum
    expect(km('river-danube', [16.4, 48.2])).toBeLessThan(25) // Vienna
    expect(km('river-amazon', [-60, -3.15])).toBeLessThan(40) // Manaus
    expect(km('desert-sahara', [5, 24])).toBe(0)
    expect(km('desert-sahara', [2.35, 48.86])).toBeGreaterThan(1000)
    expect(km('sea-mediterranean-sea', [25, 38.5])).toBe(0) // the Aegean belongs to it
    expect(km('sea-black-sea', [34, 43])).toBe(0)
    expect(km('mountain-everest', [86.925, 27.988])).toBeLessThan(5)
    expect(km('lake-victoria', [33, -1])).toBe(0)
  })
  it('picks five different kinds, and the same ones for everybody on a day', () => {
    for (const s of seeds) {
      const five = pickAtlas(features, seededRandom(s))
      expect(new Set(five.map((x) => x.kind)).size).toBe(5)
      five.forEach((x, i) => expect(x.level).toBe(ROUND_LEVELS[i]))
    }
    const ids = (s: string) => pickAtlas(features, seededRandom(s)).map((x) => x.id)
    expect(ids('2026-12-29')).toEqual(ids('2026-12-29'))
    expect(ids('2026-12-29')).not.toEqual(ids('2026-12-30'))
  })
})

describe('constellations', () => {
  it('has the true shape, and starts well away from the answer', () => {
    for (const s of seeds) {
      const rounds = pickFormations(cities, seededRandom(s))
      for (const f of rounds) {
        const { center } = f.start
        const truth = f.cities.map((c) => c.location)
        placed(f, f.start).forEach((p, i) => expect(distanceKm(p, truth[i])).toBeGreaterThan(500))
        expect(Math.abs(center[1])).toBeLessThanOrEqual(45)
        expect(Math.abs(Math.log(f.start.scale))).toBeGreaterThan(0.3)
        expect(f.start.rotation).toBeGreaterThanOrEqual(50)
      }
    }
  })
  it('follows a dragged city, which turns and resizes the formation', () => {
    const [f] = pickFormations(cities, seededRandom('drag'))
    const target = destination(f.start.center, 200, f.offsets[1].km * 1.3)
    const moved = dragFormation(f, f.start, '1', target)
    expect(distanceKm(placed(f, moved)[1], target)).toBeLessThan(0.01)
    expect(moved.scale).toBeCloseTo(1.3, 6)
    expect(moved.center).toEqual(f.start.center)
  })
  it('does not reward the right spot with the cities in the wrong corners', () => {
    expect(formationScore(1, 3, 3)).toBe(100)
    expect(formationScore(0.95, 0, 3)).toBe(0)
  })
})

describe('full games', () => {
  const perfect = (task: Task): Guess => {
    switch (task.kind) {
      case 'city': return { kind: 'point', point: task.city.location }
      case 'feature': return { kind: 'point', point: task.feature.parts[0][0] }
      case 'group': return { kind: 'circle', circle: task.group.best }
      case 'formation': {
        const points = task.formation.cities.map((c) => c.location)
        // The true centre, seen from any city through its offset.
        const { direction, km } = task.formation.offsets[0]
        let center = points[0]
        for (let i = 0; i < 50; i++) {
          const p = destination(center, direction, km)
          center = [center[0] + points[0][0] - p[0], center[1] + points[0][1] - p[1]]
        }
        return { kind: 'placement', placement: { center, rotation: 0, scale: 1 } }
      }
    }
  }
  it.each<Mode>(['encircle', 'atlas', 'constellations'])('%s: a perfect game is 800', (mode) => {
    for (const s of seeds.slice(0, 40)) expect(totalScore(play(mode, s, perfect)), s).toBe(800)
  })
  it('budget: a perfect game is 800', () => {
    const game = play('budget', 'x', (t) => ({
      kind: 'circle', circle: { center: t.kind === 'city' ? t.city.location : [0, 0], radiusKm: MIN_RADIUS_KM },
    }))
    expect(totalScore(game)).toBe(800)
  })
  it('constellations: leaving the formation where it starts is worth little', () => {
    const scores = seeds.map((s) => totalScore(play('constellations', s, (t) => ({
      kind: 'placement', placement: t.kind === 'formation' ? t.formation.start : { center: [0, 0], rotation: 0, scale: 1 },
    }))))
    expect(scores.reduce((a, b) => a + b) / scores.length).toBeLessThan(20)
  })
})
