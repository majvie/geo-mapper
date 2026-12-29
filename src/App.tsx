import { useCallback, useEffect, useMemo, useState } from 'react'
import bordersUrl from 'world-atlas/countries-50m.json?url'
import { Globe } from './components/Globe'
import { PopulationPicker } from './components/PopulationPicker'
import { ResultCard } from './components/ResultCard'
import { Summary } from './components/Summary'
import { loadCities, type City } from './game/cities'
import { loadCountries, NO_COUNTRIES, type Countries } from './game/countries'
import type { LngLat, Region } from './game/geo'
import { formatArea } from './game/format'
import { populationRange } from './game/population'
import { insideScore, ROUND_MULTIPLIERS } from './game/scoring'
import { MODE_LABELS } from './game/share'
import { advance, currentRound, maxScore, newGame, submitGuess, totalScore, type Game, type Mode } from './game/state'

const MODES: Mode[] = ['classic', 'confidence', 'population']
const HELP: Record<Mode, string> = {
  classic: 'Rotate the globe, then tap as close to the city as you can.',
  confidence: 'Find the spot, then draw a circle around it. Smaller areas score more, but only if you catch the city.',
  population: 'Tap where the city is, then guess how many people live there. Each counts for half.',
}

/** `?seed=anything` gives everyone the same five cities; otherwise each game is random. */
const params = new URLSearchParams(window.location.search)
const sharedSeed = params.get('seed')
const startMode = MODES.find((m) => m === params.get('mode')) ?? 'classic'
const randomSeed = () => Math.random().toString(36).slice(2, 10)

export function App() {
  const [cities, setCities] = useState<City[] | null>(null)
  const [countries, setCountries] = useState<Countries>(NO_COUNTRIES)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(startMode)
  // Each tab keeps its own game, so switching back and forth loses nothing.
  const [games, setGames] = useState<Record<Mode, Game> | null>(null)
  const [region, setRegion] = useState<Region | null>(null)
  /** Population mode: the pin that has been placed but not confirmed. */
  const [draft, setDraft] = useState<LngLat | null>(null)
  const [drawTool, setDrawTool] = useState(false)
  /** Modes whose instructions have been dismissed by zooming in. */
  const [helped, setHelped] = useState<Mode[]>([])
  const [hint, setHint] = useState<{ text: string } | null>(null)

  useEffect(() => {
    let current = true
    const load = async () => {
      const list = await loadCities()
      return { list, borders: await loadCountries(bordersUrl, list) }
    }
    load().then(
      ({ list, borders }) => {
        if (!current) return
        setCountries(borders)
        setCities(list)
        setGames({
          classic: newGame('classic', list, sharedSeed ?? randomSeed()),
          confidence: newGame('confidence', list, sharedSeed ?? randomSeed()),
          population: newGame('population', list, sharedSeed ?? randomSeed()),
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
    (point: LngLat) => {
      if (mode === 'population') setDraft(point)
      else update((g) => submitGuess(g, { kind: 'point', point }, countries.match))
    },
    [mode, update, countries],
  )
  const drawRegion = useCallback((next: Region | null) => {
    setRegion(next)
    setHint(null)
    if (next) setDrawTool(false) // done: one finger rotates the globe again
  }, [])
  const dismissHelp = useCallback(() => setHelped((all) => (all.includes(mode) ? all : [...all, mode])), [mode])
  const showHint = useCallback((text: string) => setHint({ text }), [])

  const range = useMemo(() => cities && populationRange(cities), [cities])

  if (error) return <div className="message">{error}. Please reload the page.</div>
  if (!games || !cities || !range) return <div className="message">Loading cities…</div>

  const game = games[mode]
  const round = currentRound(game)
  const city = game.cities[round]
  const guessing = game.phase === 'guessing'
  const result = guessing ? null : game.results[round]
  const shownRegion = result ? (result.guess.kind === 'region' ? result.guess.region : null) : region

  const clearGuess = () => {
    setRegion(null)
    setDraft(null)
    setDrawTool(false)
    setHint(null)
  }
  const switchMode = (next: Mode) => {
    if (next === mode) return
    setMode(next)
    clearGuess()
  }
  const confirmRegion = () => {
    if (!region) return
    update((g) => submitGuess(g, { kind: 'region', region }, countries.match))
    clearGuess()
  }
  const confirmPopulation = (population: number) => {
    if (!draft) return
    update((g) => submitGuess(g, { kind: 'population', point: draft, population }, countries.match))
    clearGuess()
  }
  const playAgain = () => {
    update(() => newGame(mode, cities, randomSeed()))
    clearGuess()
  }
  const startDrawing = () => {
    setRegion(null)
    setHint(null)
    setDrawTool(true)
  }

  return (
    <>
      <Globe
        mode={mode}
        roundKey={`${mode}-${game.seed}-${round}`}
        guessing={guessing}
        drawTool={drawTool}
        region={shownRegion}
        draft={draft}
        result={result}
        onPoint={guessPoint}
        onRegion={drawRegion}
        onHint={showHint}
        onZoom={dismissHelp}
        borders={countries.lines}
      />

      <header className="hud">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          <span>Geo Mapper</span>
        </div>
        <nav className="tabs" role="tablist" aria-label="Game mode">
          {MODES.map((m) => (
            <button key={m} role="tab" aria-selected={m === mode} onClick={() => switchMode(m)}>
              {MODE_LABELS[m]}
            </button>
          ))}
        </nav>
        <div className="score" aria-live="polite">
          {game.phase !== 'finished' && (
            <span>Round {round + 1}/{game.cities.length} · {ROUND_MULTIPLIERS[round]}×</span>
          )}
          <strong>{totalScore(game)}</strong><small>/ {maxScore(game)}</small>
        </div>
        {game.phase !== 'finished' && (
          <h1>
            Find <em>{city.name}, {city.country}</em>
          </h1>
        )}
      </header>

      <div className="bottom">
        {hint && guessing && <div className="hint" role="status">{hint.text}</div>}
        {round === 0 && guessing && !hint && !region && !draft && !drawTool && !helped.includes(mode) && (
          <p className="help">{HELP[mode]}</p>
        )}

        {mode === 'confidence' && guessing && (
          <div className="toolbar">
            {drawTool ? (
              <>
                <p>Circle the area with one finger or the mouse</p>
                <div className="buttons">
                  <button onClick={() => setDrawTool(false)}>Cancel</button>
                </div>
              </>
            ) : region ? (
              <>
                <p>
                  <strong>{insideScore(region.areaKm2)} points</strong> if the city is inside
                  <small>{formatArea(region.areaKm2)}</small>
                </p>
                <div className="buttons">
                  <button onClick={startDrawing}>Redraw</button>
                  <button className="primary" onClick={confirmRegion}>Confirm</button>
                </div>
              </>
            ) : (
              <div className="buttons">
                <button className="primary" onClick={startDrawing}>✏️ Draw area</button>
              </div>
            )}
          </div>
        )}
        {mode === 'population' && guessing && draft && (
          <PopulationPicker key={`${game.seed}-${round}`} range={range} onConfirm={confirmPopulation} />
        )}

        {game.phase === 'revealed' && result && (
          <ResultCard
            result={result}
            last={round === game.cities.length - 1}
            onNext={() => update(advance)}
          />
        )}
      </div>
      {game.phase === 'finished' && (
        <Summary key={game.seed} game={game} onPlayAgain={playAgain} />
      )}
    </>
  )
}
