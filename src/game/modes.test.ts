import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { KIND_LABELS, nearestOnFeature, pickAtlas, ROUND_LEVELS, type Feature, type FeatureKind } from './atlas'
import { parseCities, seededRandom } from './cities'
import { circleEditor, dragCircle, dragFormation, positionOf, radiusAt } from './editor'
import { bearing, circleRing, destination, distanceKm, framing, smallestCircle, type LngLat } from './geo'
import { pickFormations, pickGroups, placed } from './groups'
import { revealOf } from './reveal'
import { budgetScore, encircleScore, MIN_RADIUS_KM, RADIUS_BUDGET_KM } from './scoring'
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

describe('budget', () => {
  it('prefers a hit to a miss and a small circle to a large one', () => {
    expect(budgetScore(MIN_RADIUS_KM, 0)).toBe(100)
    expect(budgetScore(800, 0)).toBe(92)
    expect(budgetScore(RADIUS_BUDGET_KM, 0)).toBe(60)
    expect(budgetScore(MIN_RADIUS_KM, 1)).toBeLessThanOrEqual(50)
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
  it('punishes missing cities, intruders and size', () => {
    expect(encircleScore(4, 4, 0, 1000, 1000)).toBe(100)
    expect(encircleScore(4, 4, 0, 1100, 1000)).toBe(100)
    expect(encircleScore(4, 4, 0, 2200, 1000)).toBe(50)
    expect(encircleScore(3, 4, 0, 900, 1000)).toBe(56)
    expect(encircleScore(4, 4, 1, 1000, 1000)).toBe(70)
    expect(encircleScore(0, 4, 0, 25, 1000)).toBe(0)
  })
})

describe('atlas', () => {
  it('has every kind at every difficulty', () => {
    expect(new Set(features.map((f) => f.id)).size).toBe(features.length)
    for (const kind of Object.keys(KIND_LABELS) as FeatureKind[]) {
      for (const level of ROUND_LEVELS) {
        expect(features.filter((f) => f.kind === kind && f.level === level).length, `${kind} ${level}`).toBeGreaterThanOrEqual(3)
      }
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
      const five = pickAtlas(features, cities, seededRandom(s))
      expect(new Set(five.map((x) => ('kind' in x ? x.kind : 'city'))).size).toBe(5)
      five.forEach((x, i) => 'kind' in x && expect(x.level).toBe(ROUND_LEVELS[i]))
    }
    const ids = (s: string) => pickAtlas(features, cities, seededRandom(s)).map((x) => x.id)
    expect(ids('2026-12-29')).toEqual(ids('2026-12-29'))
    expect(ids('2026-12-29')).not.toEqual(ids('2026-12-30'))
  })
})

describe('constellations', () => {
  it('has the true shape, and starts well away from the answer', () => {
    for (const s of seeds) {
      const rounds = pickFormations(cities, seededRandom(s))
      expect(rounds.map((f) => f.moves)).toEqual(['move', 'rotate', 'rotate', 'resize', 'resize'])
      for (const f of rounds) {
        const { center } = f.start
        const truth = f.cities.map((c) => c.location)
        placed(f, f.start).forEach((p, i) => expect(distanceKm(p, truth[i])).toBeGreaterThan(500))
        expect(Math.abs(center[1])).toBeLessThanOrEqual(45)
        expect(f.start.scale === 1).toBe(f.moves !== 'resize')
        expect(f.start.rotation === 0).toBe(f.moves === 'move')
      }
    }
  })
  it('follows a dragged city, but only as far as the round allows', () => {
    const [move, rotate, , resize] = pickFormations(cities, seededRandom('drag'))
    const target = destination(resize.start.center, 200, 1500)
    expect(distanceKm(placed(resize, dragFormation(resize, resize.start, '1', target))[1], target)).toBeLessThan(0.01)
    const turned = dragFormation(rotate, rotate.start, '1', destination(rotate.start.center, 200, 1500))
    expect(turned.scale).toBe(1)
    expect(turned.rotation).not.toBe(rotate.start.rotation)
    expect(dragFormation(move, move.start, '1', target)).toEqual(move.start)
  })
})

describe('full games', () => {
  const perfect = (task: Task): Guess => {
    switch (task.kind) {
      case 'city': return { kind: 'point', point: task.city.location }
      case 'feature': return { kind: 'point', point: task.feature.parts[0][0] }
      case 'group': return { kind: 'circle', circle: { ...task.group.best, radiusKm: task.group.best.radiusKm * 1.05 } }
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
    expect(scores.reduce((a, b) => a + b) / scores.length).toBeLessThan(150)
  })
})
