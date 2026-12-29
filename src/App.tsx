import { useCallback, useEffect, useState } from 'react'
import { Globe } from './components/Globe'
import { ResultCard } from './components/ResultCard'
import { Summary } from './components/Summary'
import { loadCities, type City } from './game/cities'
import type { LngLat, Region } from './game/geo'
import { formatArea } from './game/format'
import { insideScore, ROUND_MULTIPLIERS } from './game/scoring'
import { advance, currentRound, newGame, submitGuess, totalScore, type Game, type Mode } from './game/state'

const MODES: { id: Mode; label: string; help: string }[] = [
  { id: 'classic', label: 'Classic', help: 'Rotate the globe, then tap as close to the city as you can.' },
  {
    id: 'confidence', label: 'Confidence',
    help: 'Press and hold, then circle where you think the city is. Smaller areas score more, but only if you catch it.',
  },
]

/** `?seed=anything` gives everyone the same five cities; otherwise each game is random. */
const sharedSeed = new URLSearchParams(window.location.search).get('seed')
const randomSeed = () => Math.random().toString(36).slice(2, 10)

export function App() {
  const [cities, setCities] = useState<City[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('classic')
  // Each tab keeps its own game, so switching back and forth loses nothing.
  const [games, setGames] = useState<Record<Mode, Game> | null>(null)
  const [region, setRegion] = useState<Region | null>(null)
  const [drawTool, setDrawTool] = useState(false)
  const [hint, setHint] = useState<{ text: string } | null>(null)

  useEffect(() => {
    let current = true
    loadCities().then(
      (list) => {
        if (!current) return
        setCities(list)
        setGames({
          classic: newGame('classic', list, sharedSeed ?? randomSeed()),
          confidence: newGame('confidence', list, sharedSeed ?? randomSeed()),
        })
      },
      (e: Error) => current && setError(e.message),
    )
    return () => { current = false }
  }, [])

  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(null), 3500)
    return () => clearTimeout(timer)
  }, [hint])

  const update = useCallback(
    (change: (game: Game) => Game) => setGames((all) => all && { ...all, [mode]: change(all[mode]) }),
    [mode],
  )
  const guessPoint = useCallback(
    (point: LngLat) => update((g) => submitGuess(g, { kind: 'point', point })),
    [update],
  )
  const drawRegion = useCallback((next: Region | null) => {
    setRegion(next)
    setHint(null)
  }, [])
  const showHint = useCallback((text: string) => setHint({ text }), [])

  if (error) return <div className="message">{error}. Please reload the page.</div>
  if (!games || !cities) return <div className="message">Loading cities…</div>

  const game = games[mode]
  const round = currentRound(game)
  const city = game.cities[round]
  const guessing = game.phase === 'guessing'
  const result = guessing ? null : game.results[round]
  const shownRegion = result ? (result.guess.kind === 'region' ? result.guess.region : null) : region

  const switchMode = (next: Mode) => {
    if (next === mode) return
    setMode(next)
    setRegion(null)
    setHint(null)
  }
  const confirmRegion = () => {
    if (!region) return
    update((g) => submitGuess(g, { kind: 'region', region }))
    setRegion(null)
    setHint(null)
  }
  const playAgain = () => {
    update(() => newGame(mode, cities, randomSeed()))
    setRegion(null)
  }

  return (
    <>
      <Globe
        mode={mode}
        roundKey={`${mode}-${game.seed}-${round}`}
        guessing={guessing}
        drawTool={drawTool}
        region={shownRegion}
        result={result}
        onPoint={guessPoint}
        onRegion={drawRegion}
        onHint={showHint}
      />

      <header className="hud">
        <nav className="tabs" role="tablist" aria-label="Game mode">
          {MODES.map((m) => (
            <button key={m.id} role="tab" aria-selected={m.id === mode} onClick={() => switchMode(m.id)}>
              {m.label}
            </button>
          ))}
        </nav>
        {game.phase !== 'finished' && (
          <>
            <p className="round">
              Round {round + 1} of {game.cities.length} · {ROUND_MULTIPLIERS[round]}× points
            </p>
            <h1>
              Find <em>{city.name}, {city.country}</em>
            </h1>
          </>
        )}
        {round === 0 && guessing && !region && <p className="help">{MODES.find((m) => m.id === mode)!.help}</p>}
      </header>

      <div className="score" aria-live="polite">
        <span>Score</span>
        <strong>{totalScore(game)}</strong>
      </div>

      {hint && guessing && <div className="hint" role="status">{hint.text}</div>}

      {mode === 'confidence' && guessing && (
        <div className="toolbar">
          {region && (
            <p>
              {formatArea(region.areaKm2)} · <strong>{insideScore(region.areaKm2)} points</strong> if the city is inside
            </p>
          )}
          <div className="buttons">
            <button aria-pressed={!drawTool} onClick={() => setDrawTool(false)}>✋ Move</button>
            <button aria-pressed={drawTool} onClick={() => setDrawTool(true)}>✏️ Draw</button>
            <button className="primary" disabled={!region} onClick={confirmRegion}>Confirm</button>
          </div>
        </div>
      )}

      {game.phase === 'revealed' && result && (
        <ResultCard
          result={result}
          last={round === game.cities.length - 1}
          onNext={() => update(advance)}
        />
      )}
      {game.phase === 'finished' && <Summary game={game} onPlayAgain={playAgain} />}
    </>
  )
}
