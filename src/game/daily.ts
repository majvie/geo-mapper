/** Remembers today's Atlas answers, so that reloading the page is not a second try. */
import { advance, submitGuess, type Game, type Guess, type Matcher } from './state'

const KEY = 'geo-mapper:atlas'

export function saveDaily(game: Game) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ seed: game.seed, guesses: game.results.map((r) => r.guess) }))
  } catch {
    // Private browsing: the game works, it is just not remembered.
  }
}

/** Replays the saved answers if they belong to this game. */
export function restoreDaily(game: Game, match: Matcher): Game {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { seed: string; guesses: Guess[] } | null
    if (saved?.seed !== game.seed) return game
    return saved.guesses.reduce((g, guess) => advance(submitGuess(g, guess, match)), game)
  } catch {
    return game
  }
}
