import { pickCities, seededRandom, type City } from './cities'
import { distanceKm, nearestOnOutline, regionContains, type LngLat, type Region } from './geo'
import {
  confidenceScore, distanceScore, locationScore, MAX_ROUND, populationScore, ROUND_MULTIPLIERS, type PlaceMatch,
} from './scoring'

export type Mode = 'classic' | 'confidence' | 'population'

export type Guess =
  | { kind: 'point'; point: LngLat }
  | { kind: 'region'; region: Region }
  | { kind: 'population'; point: LngLat; population: number }

/** Everything about one answer. This is the record to send to a server later on. */
export interface RoundResult {
  city: City
  guess: Guess
  /** Where the line to the city starts: the tap, or the nearest edge of the region. */
  from: LngLat
  /** Distance to the tap or region edge; 0 if the city is inside the region. */
  distanceKm: number
  hit: boolean
  /** 0-100, before the multiplier. */
  score: number
  multiplier: number
  /** Extra location points for tapping the right country or continent (already in the score). */
  bonus?: { match: PlaceMatch; points: number }
  /** The two halves of a population round, each 0-100; `score` is their average. */
  parts?: { location: number; population: number }
}

export interface Game {
  mode: Mode
  seed: string
  cities: City[]
  results: RoundResult[]
  phase: 'guessing' | 'revealed' | 'finished'
}

export function newGame(mode: Mode, cities: City[], seed: string): Game {
  return { mode, seed, cities: pickCities(cities, seededRandom(seed)), results: [], phase: 'guessing' }
}

/** Index of the round being played or shown. */
export function currentRound(game: Game): number {
  return game.phase === 'guessing' ? game.results.length : game.results.length - 1
}

export function totalScore(game: Game): number {
  return game.results.reduce((sum, r) => sum + r.score * r.multiplier, 0)
}

export function maxScore(game: Game): number {
  return game.cities.reduce((sum, _, round) => sum + MAX_ROUND * ROUND_MULTIPLIERS[round], 0)
}

export type Matcher = (point: LngLat, city: City) => PlaceMatch | null

export function evaluate(city: City, guess: Guess, round: number, match: Matcher): RoundResult {
  const multiplier = ROUND_MULTIPLIERS[round]
  if (guess.kind === 'region') {
    const hit = regionContains(guess.region, city.location)
    const edge = nearestOnOutline(guess.region, city.location)
    const km = hit ? 0 : edge.km
    const score = confidenceScore(guess.region.areaKm2, km)
    return { city, guess, from: edge.point, distanceKm: km, hit, score, multiplier }
  }
  const km = distanceKm(guess.point, city.location)
  const place = match(guess.point, city)
  const location = locationScore(km, place)
  const lift = location - distanceScore(km)
  const bonus = place && lift > 0 ? { match: place, points: lift } : undefined
  const base = { city, guess, from: guess.point, distanceKm: km, hit: false, multiplier, bonus }
  if (guess.kind === 'point') return { ...base, score: location }
  const population = populationScore(guess.population, city.population)
  return { ...base, score: Math.round((location + population) / 2), parts: { location, population } }
}

export function submitGuess(game: Game, guess: Guess, match: Matcher): Game {
  if (game.phase !== 'guessing') return game
  const round = game.results.length
  return { ...game, results: [...game.results, evaluate(game.cities[round], guess, round, match)], phase: 'revealed' }
}

export function advance(game: Game): Game {
  if (game.phase !== 'revealed') return game
  return { ...game, phase: game.results.length === game.cities.length ? 'finished' : 'guessing' }
}
