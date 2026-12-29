import { nearestOnFeature, pickAtlas, type Feature } from './atlas'
import { pickCities, seededRandom, type City } from './cities'
import {
  bearing, circleRing, destination, distanceKm, nearestOnOutline, overlap, regionContains, type Circle, type LngLat, type Region,
} from './geo'
import { pickFormations, pickGroups, placed, type CityGroup, type Formation, type Placement } from './groups'
import {
  budgetScore, confidenceScore, distanceScore, encircleScore, formationScore, locationScore, MAX_ROUND,
  MIN_RADIUS_KM, populationScore, RADIUS_BUDGET_KM, ROUND_MULTIPLIERS, type PlaceMatch,
} from './scoring'

export const MODES = ['classic', 'confidence', 'population', 'budget', 'encircle', 'atlas', 'constellations'] as const
export type Mode = (typeof MODES)[number]

/** What a round asks for. */
export type Task =
  | { kind: 'city'; city: City }
  | { kind: 'feature'; feature: Feature }
  | { kind: 'group'; group: CityGroup }
  | { kind: 'formation'; formation: Formation }

export type Guess =
  | { kind: 'point'; point: LngLat }
  | { kind: 'region'; region: Region }
  | { kind: 'population'; point: LngLat; population: number }
  | { kind: 'circle'; circle: Circle }
  | { kind: 'placement'; placement: Placement }

/** Everything about one answer. This is the record to send to a server later on. */
export interface RoundResult {
  task: Task
  guess: Guess
  /** 0-100, before the multiplier. */
  score: number
  multiplier: number
  /** How far off the answer was; 0 if the target is inside the area. An average for constellations. */
  distanceKm: number
  /** The target was inside the area the player marked, or the player tapped inside the target. */
  hit: boolean
  /** From the answer to the right place, one line per target that was missed. */
  gaps: { from: LngLat; to: LngLat; km: number }[]
  /** Extra location points for tapping the right country or continent (already in the score). */
  bonus?: { match: PlaceMatch; points: number }
  /** The two halves of a population round, each 0-100; `score` is their average. */
  parts?: { location: number; population: number }
  /** Encircle and Constellations: intersection over union with the right answer, 0-1. */
  overlap?: number
  /** Encircle: ids of the cities on the wrong side of the circle. */
  wrong?: string[]
}

export interface Game {
  mode: Mode
  seed: string
  tasks: Task[]
  results: RoundResult[]
  phase: 'guessing' | 'revealed' | 'finished'
}

function makeTasks(mode: Mode, cities: City[], features: Feature[], seed: string): Task[] {
  const random = seededRandom(seed)
  const cityTask = (city: City): Task => ({ kind: 'city', city })
  if (mode === 'encircle') return pickGroups(cities, random).map((group) => ({ kind: 'group', group }))
  if (mode === 'constellations') {
    return pickFormations(cities, random).map((formation) => ({ kind: 'formation', formation }))
  }
  if (mode === 'atlas') {
    return pickAtlas(features, random).map((feature) => ({ kind: 'feature', feature }))
  }
  return pickCities(cities, random).map(cityTask)
}

export function newGame(mode: Mode, cities: City[], features: Feature[], seed: string): Game {
  return { mode, seed, tasks: makeTasks(mode, cities, features, seed), results: [], phase: 'guessing' }
}

/** Index of the round being played or shown. */
export function currentRound(game: Game): number {
  return game.phase === 'guessing' ? game.results.length : game.results.length - 1
}

export function totalScore(game: Game): number {
  return game.results.reduce((sum, r) => sum + r.score * r.multiplier, 0)
}

export function maxScore(game: Game): number {
  return game.tasks.reduce((sum, _, round) => sum + MAX_ROUND * ROUND_MULTIPLIERS[round], 0)
}

/** Budget mode: the radius that is left. */
export function radiusLeft(game: Game): number {
  return game.results.reduce((left, r) => left - (r.guess.kind === 'circle' ? r.guess.circle.radiusKm : 0), RADIUS_BUDGET_KM)
}

/** The largest circle allowed now, keeping enough for a smallest circle in each later round. */
export function largestRadius(game: Game): number {
  return radiusLeft(game) - MIN_RADIUS_KM * (game.tasks.length - game.results.length - 1)
}

export type Matcher = (point: LngLat, city: City) => PlaceMatch | null

function evaluate(task: Task, guess: Guess, match: Matcher): Omit<RoundResult, 'multiplier'> {
  if (task.kind === 'formation' && guess.kind === 'placement') {
    const gaps = placed(task.formation, guess.placement).map((from, i) => {
      const to = task.formation.cities[i].location
      return { from, to, km: distanceKm(from, to) }
    })
    const truth = gaps.map((g) => g.to)
    const iou = overlap(gaps.map((g) => g.from), truth)
    const matched = gaps.filter((g) => truth.every((t) => distanceKm(g.from, t) >= g.km)).length
    return {
      task, guess, gaps, hit: false, overlap: iou, score: formationScore(iou, matched, gaps.length),
      distanceKm: gaps.reduce((sum, g) => sum + g.km, 0) / gaps.length,
    }
  }
  if (task.kind === 'group' && guess.kind === 'circle') {
    const { center, radiusKm } = guess.circle
    const { include, exclude, best } = task.group
    const inside = (c: City) => distanceKm(center, c.location) <= radiusKm
    const missed = include.filter((c) => !inside(c))
    const intruders = exclude.filter(inside)
    const iou = overlap(circleRing(guess.circle), circleRing(best))
    return {
      task, guess, gaps: [], distanceKm: 0, overlap: iou, hit: !missed.length && !intruders.length,
      wrong: [...missed, ...intruders].map((c) => c.id),
      score: encircleScore(iou, intruders.length),
    }
  }
  if (task.kind === 'feature' && guess.kind === 'point') {
    const { point: to, km } = nearestOnFeature(task.feature, guess.point)
    return {
      task, guess, distanceKm: km, hit: km === 0, score: distanceScore(km),
      gaps: km > 0 ? [{ from: guess.point, to, km }] : [],
    }
  }
  if (task.kind !== 'city' || guess.kind === 'placement') throw new Error(`Cannot answer ${task.kind} with ${guess.kind}`)

  const { city } = task
  const to = city.location
  if (guess.kind === 'region' || guess.kind === 'circle') {
    let hit: boolean
    let edge: { point: LngLat; km: number }
    if (guess.kind === 'region') {
      hit = regionContains(guess.region, to)
      edge = nearestOnOutline(guess.region, to)
    } else {
      const { center, radiusKm } = guess.circle
      const km = distanceKm(center, to) - radiusKm
      hit = km <= 0
      edge = { km, point: destination(center, bearing(center, to), radiusKm) }
    }
    const km = hit ? 0 : edge.km
    return {
      task, guess, hit, distanceKm: km, gaps: hit ? [] : [{ from: edge.point, to, km }],
      score: guess.kind === 'region' ? confidenceScore(guess.region.areaKm2, km) : budgetScore(guess.circle.radiusKm, km),
    }
  }
  const km = distanceKm(guess.point, to)
  const place = match(guess.point, city)
  const location = locationScore(km, place)
  const lift = location - distanceScore(km)
  const bonus = place && lift > 0 ? { match: place, points: lift } : undefined
  const base = { task, guess, distanceKm: km, hit: false, gaps: [{ from: guess.point, to, km }], bonus }
  if (guess.kind === 'point') return { ...base, score: location }
  const population = populationScore(guess.population, city.population)
  return { ...base, score: Math.round((location + population) / 2), parts: { location, population } }
}

export function submitGuess(game: Game, guess: Guess, match: Matcher): Game {
  if (game.phase !== 'guessing') return game
  const round = game.results.length
  const result = { ...evaluate(game.tasks[round], guess, match), multiplier: ROUND_MULTIPLIERS[round] }
  return { ...game, results: [...game.results, result], phase: 'revealed' }
}

export function advance(game: Game): Game {
  if (game.phase !== 'revealed') return game
  return { ...game, phase: game.results.length === game.tasks.length ? 'finished' : 'guessing' }
}
