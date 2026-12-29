/** Remembers today's Atlas answers, so that reloading the page is not a second try. */
import { advance, submitGuess, type Game, type Guess, type Matcher } from './state'

const KEY = 'geo-mapper:atlas'

const placesOf = (game: Game) => game.tasks.map((t) => (t.kind === 'feature' ? t.feature.id : '')).join()

export function saveDaily(game: Game) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ seed: game.seed, places: placesOf(game), guesses: game.results.map((r) => r.guess) }))
  } catch {
    // Private browsing: the game works, it is just not remembered.
  }
}

/** Replays the saved answers if they belong to this game. */
export function restoreDaily(game: Game, match: Matcher): Game {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { seed: string; places: string; guesses: Guess[] } | null
    // An update of the site can change today's places; then the old answers do not fit.
    if (saved?.seed !== game.seed || saved.places !== placesOf(game)) return game
    return saved.guesses.reduce((g, guess) => advance(submitGuess(g, guess, match)), game)
  } catch {
    return game
  }
}
