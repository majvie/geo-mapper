import { pickCities, seededRandom, type City } from './cities'
import { distanceKm, nearestOnOutline, regionContains, type LngLat, type Region } from './geo'
import { classicScore, confidenceScore, ROUND_MULTIPLIERS } from './scoring'

export type Mode = 'classic' | 'confidence'

export type Guess = { kind: 'point'; point: LngLat } | { kind: 'region'; region: Region }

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

export function evaluate(city: City, guess: Guess, round: number): RoundResult {
  const multiplier = ROUND_MULTIPLIERS[round]
  if (guess.kind === 'point') {
    const km = distanceKm(guess.point, city.location)
    return { city, guess, from: guess.point, distanceKm: km, hit: false, score: classicScore(km), multiplier }
  }
  const hit = regionContains(guess.region, city.location)
  const edge = nearestOnOutline(guess.region, city.location)
  const km = hit ? 0 : edge.km
  return {
    city, guess, from: edge.point, distanceKm: km, hit, multiplier,
    score: confidenceScore(guess.region.areaKm2, km),
  }
}

export function submitGuess(game: Game, guess: Guess): Game {
  if (game.phase !== 'guessing') return game
  const round = game.results.length
  return { ...game, results: [...game.results, evaluate(game.cities[round], guess, round)], phase: 'revealed' }
}

export function advance(game: Game): Game {
  if (game.phase !== 'revealed') return game
  return { ...game, phase: game.results.length === game.cities.length ? 'finished' : 'guessing' }
}
