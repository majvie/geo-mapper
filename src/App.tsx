import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import bordersUrl from 'world-atlas/countries-50m.json?url'
import { Chips } from './components/Chips'
import { CirclePanel } from './components/CirclePanel'
import { Globe } from './components/Globe'
import { PopulationPicker } from './components/PopulationPicker'
import { ResultCard } from './components/ResultCard'
import { Summary } from './components/Summary'
import { isDaily, KIND_LABELS, loadFeatures, today, type Feature } from './game/atlas'
import { loadCities, type City } from './game/cities'
import { loadCountries, NO_COUNTRIES, type Countries } from './game/countries'
import { restoreDaily, saveDaily } from './game/daily'
import { circleEditor, dragCircle, dragFormation, formationEditor, type CircleDraft } from './game/editor'
import type { LngLat, Region } from './game/geo'
import type { Moves, Placement } from './game/groups'
import { revealOf } from './game/reveal'
import { formatArea, formatKm } from './game/format'
import { populationRange } from './game/population'
import { budgetScore, insideScore, MIN_RADIUS_KM, RADIUS_BUDGET_KM, ROUND_MULTIPLIERS } from './game/scoring'
import { MODE_LABELS } from './game/share'
import {
  advance, currentRound, largestRadius, maxScore, MODES, newGame, radiusLeft, submitGuess, totalScore,
  type Game, type Guess, type Mode, type Task,
} from './game/state'

const HELP: Record<Mode, string> = {
  classic: 'Rotate the globe, then tap as close to the city as you can.',
  confidence: 'Find the spot, then draw a circle around it. Smaller areas score more, but only if you catch the city.',
  population: 'Tap where the city is, then guess how many people live there. Each counts for half.',
  budget: `You have ${formatKm(RADIUS_BUDGET_KM)} of circle radius for all five cities. Save it for the ones you are unsure about.`,
  encircle: 'Draw the smallest circle that contains all the green cities and none of the orange ones.',
  atlas: 'Today’s five places. Tap anywhere on a river or inside a sea, desert or island; only the nearest part counts.',
  constellations: 'These three cities are in the right formation, but in the wrong place. Put them where they belong.',
}

const MOVE_HELP: Record<Moves, string> = {
  move: 'Drag ✥ or tap the globe to move the cities',
  rotate: 'Drag ✥ to move · drag a city to turn',
  resize: 'Drag ✥ to move · drag a city to turn and resize',
}
const DEFAULT_RADIUS_KM = 500
const MAX_RADIUS_KM = 5_000

/** `?seed=anything` gives everyone the same five rounds; otherwise each game is random, except the daily Atlas. */
const params = new URLSearchParams(window.location.search)
const sharedSeed = params.get('seed')
const startMode = MODES.find((m) => m === params.get('mode')) ?? 'classic'
const randomSeed = () => Math.random().toString(36).slice(2, 10)

function Title({ task }: { task: Task }) {
  if (task.kind === 'city') return <>Find <em>{task.city.name}, {task.city.country}</em></>
  if (task.kind === 'group') return <>Circle <em>these {task.group.include.length} cities</em></>
  if (task.kind === 'formation') return <>Place <em>{task.formation.cities.map((c) => c.name).join(', ')}</em></>
  const { name, kind, hint } = task.feature
  return <>Find <em>{name}</em> <small>{KIND_LABELS[kind]} · {hint}</small></>
}

export function App() {
  const [cities, setCities] = useState<City[] | null>(null)
  const [features, setFeatures] = useState<Feature[]>([])
  const [countries, setCountries] = useState<Countries>(NO_COUNTRIES)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(startMode)
  // Each tab keeps its own game, so switching back and forth loses nothing.
  const [games, setGames] = useState<Record<Mode, Game> | null>(null)
  const [region, setRegion] = useState<Region | null>(null)
  /** Population mode: the pin that has been placed but not confirmed. */
  const [draft, setDraft] = useState<LngLat | null>(null)
  /** Budget and Encircle: the circle being adjusted. */
  const [circle, setCircle] = useState<CircleDraft | null>(null)
  /** Constellations: where the formation has been moved to, or null if untouched. */
  const [placement, setPlacement] = useState<Placement | null>(null)
  const [drawTool, setDrawTool] = useState(false)
  /** Modes whose instructions have been dismissed by zooming in. */
  const [helped, setHelped] = useState<Mode[]>([])
  const [hint, setHint] = useState<{ text: string } | null>(null)

  useEffect(() => {
    let current = true
    const load = async () => {
      const [list, shapes] = await Promise.all([loadCities(), loadFeatures()])
      return { list, shapes, borders: await loadCountries(bordersUrl, list) }
    }
    load().then(
      ({ list, shapes, borders }) => {
        if (!current) return
        setCountries(borders)
        setCities(list)
        setFeatures(shapes)
        const first = MODES.map((m) => {
          const game = newGame(m, list, shapes, sharedSeed ?? (m === 'atlas' ? today() : randomSeed()))
          return [m, m === 'atlas' ? restoreDaily(game, borders.match) : game]
        })
        setGames(Object.fromEntries(first) as Record<Mode, Game>)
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
  const drawRegion = useCallback((next: Region | null) => {
    setRegion(next)
    setHint(null)
    if (next) setDrawTool(false) // done: one finger rotates the globe again
  }, [])
  const dismissHelp = useCallback(() => setHelped((all) => (all.includes(mode) ? all : [...all, mode])), [mode])
  const showHint = useCallback((text: string) => setHint({ text }), [])

  const range = useMemo(() => cities && populationRange(cities), [cities])

  // The tabs do not all fit on a phone.
  const tabs = useRef<HTMLElement>(null)
  const loaded = games !== null
  useEffect(() => {
    tabs.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [mode, loaded])

  const atlas = games?.atlas
  useEffect(() => {
    if (atlas && atlas.results.length > 0 && isDaily(atlas.seed)) saveDaily(atlas)
  }, [atlas])

  const shown = games && games[mode].phase !== 'guessing' ? games[mode].results.at(-1)! : null
  const reveal = useMemo(() => shown && revealOf(shown), [shown])
  const activeTask = games && games[mode].phase === 'guessing' ? games[mode].tasks[games[mode].results.length] : null
  const editor = useMemo(() => {
    if (circle) return circleEditor(circle)
    if (activeTask?.kind !== 'formation') return null
    return formationEditor(activeTask.formation, placement ?? activeTask.formation.start)
  }, [activeTask, circle, placement])

  if (error) return <div className="message">{error}. Please reload the page.</div>
  if (!games || !cities || !range) return <div className="message">Loading cities…</div>

  const game = games[mode]
  const round = currentRound(game)
  const task = game.tasks[round]
  const radiusMax = mode === 'budget' ? largestRadius(game) : MAX_RADIUS_KM
  const guessing = game.phase === 'guessing'
  const result = guessing ? null : game.results[round]

  const clearGuess = () => {
    setRegion(null)
    setDraft(null)
    setCircle(null)
    setPlacement(null)
    setDrawTool(false)
    setHint(null)
  }
  const switchMode = (next: Mode) => {
    if (next === mode) return
    setMode(next)
    clearGuess()
  }
  const submit = (guess: Guess) => {
    update((g) => submitGuess(g, guess, countries.match))
    clearGuess()
  }
  const tapGlobe = (point: LngLat) => {
    if (mode === 'population') setDraft(point)
    else if (task.kind === 'formation') setPlacement({ ...(placement ?? task.formation.start), center: point })
    else if (task.kind === 'group' || mode === 'budget') {
      setCircle((c) => ({ radiusKm: Math.min(DEFAULT_RADIUS_KM, radiusMax), handle: 90, ...c, center: point }))
    } else submit({ kind: 'point', point })
  }
  const dragHandle = (id: string, to: LngLat) => {
    if (task.kind === 'formation') setPlacement((p) => dragFormation(task.formation, p ?? task.formation.start, id, to))
    else setCircle((c) => c && dragCircle(c, id, to, MIN_RADIUS_KM, radiusMax))
  }
  const circlePanel = {
    radiusKm: circle?.radiusKm ?? null, min: MIN_RADIUS_KM, max: radiusMax,
    onRadius: (radiusKm: number) => setCircle((c) => c && { ...c, radiusKm }),
    onConfirm: () => circle && submit({ kind: 'circle', circle: { center: circle.center, radiusKm: circle.radiusKm } }),
  }
  const playAgain = () => {
    update(() => newGame(mode, cities, features, randomSeed()))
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
        canDraw={mode === 'confidence'}
        roundKey={`${mode}-${game.seed}-${round}`}
        guessing={guessing}
        drawTool={drawTool}
        region={region}
        draft={draft}
        editor={editor}
        reveal={reveal}
        onPoint={tapGlobe}
        onHandle={dragHandle}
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
        <nav className="tabs" ref={tabs} role="tablist" aria-label="Game mode">
          {MODES.map((m) => (
            <button
              key={m} role="tab" aria-selected={m === mode} onClick={() => switchMode(m)}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </nav>
        <div className="score" aria-live="polite">
          {game.phase !== 'finished' && (
            <span>Round {round + 1}/{game.tasks.length} · {ROUND_MULTIPLIERS[round]}×</span>
          )}
          <strong>{totalScore(game)}</strong><small>/ {maxScore(game)}</small>
        </div>
        {game.phase !== 'finished' && (
          <h1><Title task={task} /></h1>
        )}
      </header>

      <div className="bottom">
        {hint && guessing && <div className="hint" role="status">{hint.text}</div>}
        {round === 0 && guessing && !hint && !region && !draft && !circle && !placement && !drawTool && !helped.includes(mode) && (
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
                  <button className="primary" onClick={() => submit({ kind: 'region', region })}>Confirm</button>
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
          <PopulationPicker key={`${game.seed}-${round}`} range={range} onConfirm={(population) => submit({ kind: 'population', point: draft, population })} />
        )}
        {mode === 'budget' && guessing && (
          <CirclePanel {...circlePanel}>
            <div className="budget">
              <span><strong>{formatKm(radiusLeft(game) - (circle?.radiusKm ?? 0))}</strong> radius left</span>
              {circle && <span><strong>{budgetScore(circle.radiusKm, 0)}</strong> points if inside</span>}
              <meter max={RADIUS_BUDGET_KM} value={radiusLeft(game) - (circle?.radiusKm ?? 0)} />
            </div>
            <Chips
              title="Cities" kind="plan"
              items={game.tasks.flatMap((t, i) => (t.kind !== 'city' ? [] : [{
                city: t.city,
                note: ROUND_MULTIPLIERS[i] > 1 ? `${ROUND_MULTIPLIERS[i]}×` : undefined,
                state: i < round ? 'done' as const : i === round ? 'now' as const : undefined,
              }]))}
            />
          </CirclePanel>
        )}
        {task.kind === 'group' && guessing && (
          <CirclePanel {...circlePanel}>
            <Chips title="Inside" kind="in" items={task.group.include.map((city) => ({ city }))} />
            {task.group.exclude.length > 0 && (
              <Chips title="Keep out" kind="out" items={task.group.exclude.map((city) => ({ city }))} />
            )}
          </CirclePanel>
        )}
        {task.kind === 'formation' && guessing && (
          <div className="toolbar">
            <p>{MOVE_HELP[task.formation.moves]}</p>
            <div className="buttons">
              <button disabled={!placement} onClick={() => setPlacement(null)}>Reset</button>
              <button
                className="primary" disabled={!placement}
                onClick={() => placement && submit({ kind: 'placement', placement })}
              >
                Confirm
              </button>
            </div>
          </div>
        )}

        {game.phase === 'revealed' && result && (
          <ResultCard
            result={result}
            last={round === game.tasks.length - 1}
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
