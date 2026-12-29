import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import bordersUrl from 'world-atlas/countries-50m.json?url'
import { Chips } from './components/Chips'
import { CirclePanel } from './components/CirclePanel'
import { Flag, preloadFlag } from './components/Flag'
import { PopulationPicker } from './components/PopulationPicker'
import { ResultCard } from './components/ResultCard'
import { Summary } from './components/Summary'
import { isDaily, KIND_LABELS, loadFeatures, today, type Feature } from './game/atlas'
import { loadCities, type City } from './game/cities'
import { loadCountries, NO_COUNTRIES, type Countries } from './game/countries'
import { restoreDaily, saveDaily } from './game/daily'
import { circleEditor, dragCircle, dragFormation, formationEditor, type CircleDraft } from './game/editor'
import type { LngLat, Region } from './game/geo'
import type { Placement } from './game/groups'
import { revealOf } from './game/reveal'
import { formatArea, formatKm } from './game/format'
import { populationRange } from './game/population'
import { budgetScore, insideScore, MIN_RADIUS_KM, RADIUS_BUDGET_KM, ROUND_MULTIPLIERS } from './game/scoring'
import { MODE_LABELS } from './game/share'
import {
  advance, currentRound, largestRadius, maxScore, MODES, newGame, radiusLeft, submitGuess, totalScore,
  type Game, type Guess, type Mode, type Task,
} from './game/state'

// The globe is most of the code. Loading it separately lets the page itself appear first.
const globe = import('./components/Globe')
const Globe = lazy(() => globe.then((m) => ({ default: m.Globe })))

const HELP: Record<Mode, string> = {
  classic: 'Rotate the globe, then tap as close to the city as you can.',
  confidence: 'Find the spot, then draw a circle around it. Smaller areas score more, but only if you catch the city.',
  population: 'Tap where the city is, then guess how many people live there. Each counts for half.',
  budget: `You have ${formatKm(RADIUS_BUDGET_KM)} of circle radius for all five cities. Save it for the ones you are unsure about.`,
  encircle: 'Match the smallest circle around the green cities. Each orange city inside costs 10%.',
  atlas: 'Today’s five places. Anywhere on a river or inside a sea, desert or island is right.',
  constellations: 'This triangle of cities is in the wrong place, turned and resized. Match the real one.',
}

const DEFAULT_RADIUS_KM = { budget: 200, encircle: 500 }
const MAX_RADIUS_KM = 5_000

/** `?seed=anything` gives everyone the same five rounds; otherwise each game is random, except the daily Atlas. */
const params = new URLSearchParams(window.location.search)
const sharedSeed = params.get('seed')
const startMode = MODES.find((m) => m === params.get('mode')) ?? 'classic'
const randomSeed = () => Math.random().toString(36).slice(2, 10)

/** Answers wait at most this long for the borders, which only add the right-country bonus. */
const BORDERS_WAIT_MS = 3_000
let borders: Promise<Countries> | null = null
const getBorders = (cities: City[]) => (borders ??= loadCountries(bordersUrl, cities))

function Title({ task, withFlag }: { task: Task; withFlag: boolean }) {
  if (task.kind === 'city' && withFlag) {
    return <>Find <em>{task.city.name}</em> <Flag code={task.city.countryCode} alt="Flag of its country" /></>
  }
  if (task.kind === 'city') return <>Find <em>{task.city.name}, {task.city.country}</em></>
  if (task.kind === 'group') return <>Circle <em>these {task.group.include.length} cities</em></>
  if (task.kind === 'formation') return <>Place <em>{task.formation.cities.map((c) => c.name).join(', ')}</em></>
  const { name, kind, hint } = task.feature
  return <>Find <em>{name}</em> <small>{KIND_LABELS[kind]} · {hint}</small></>
}

export function App() {
  const [cities, setCities] = useState<City[] | null>(null)
  const [features, setFeatures] = useState<Feature[]>([])
  const [countries, setCountries] = useState<Countries | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(startMode)
  // Each tab keeps its own game, so switching back and forth loses nothing.
  const [games, setGames] = useState<Partial<Record<Mode, Game>>>({})
  const [ready, setReady] = useState(false)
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
    loadCities().then(
      (list) => {
        if (!current) return
        setCities(list)
        // Atlas has its own data, which is loaded when it is opened.
        const first = MODES.filter((m) => m !== 'atlas').map((m) => [m, newGame(m, list, [], sharedSeed ?? randomSeed())])
        setGames((all) => ({ ...Object.fromEntries(first), ...all }))
      },
      (e: Error) => current && setError(e.message),
    )
    return () => { current = false }
  }, [])

  const wantsAtlas = mode === 'atlas'
  useEffect(() => {
    if (!wantsAtlas) return
    let current = true
    loadFeatures().then(
      (list) => {
        if (!current) return
        setFeatures(list)
        const fresh = newGame('atlas', [], list, sharedSeed ?? today())
        setGames((all) => ({ ...all, atlas: all.atlas ?? restoreDaily(fresh, NO_COUNTRIES.match) }))
      },
      (e: Error) => current && setError(e.message),
    )
    return () => { current = false }
  }, [wantsAtlas])

  // The borders are only drawn with an answer, so they wait until the globe is there.
  useEffect(() => {
    if (!ready || !cities) return
    let current = true
    getBorders(cities).then((b) => current && setCountries(b))
    return () => { current = false }
  }, [ready, cities])
  const globeReady = useCallback(() => setReady(true), [])

  const { classic } = games
  useEffect(() => classic?.tasks.forEach((t) => t.kind === 'city' && preloadFlag(t.city.countryCode)), [classic?.tasks])

  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(null), 3500)
    return () => clearTimeout(timer)
  }, [hint])

  const update = useCallback(
    (change: (game: Game) => Game) => setGames((all) => {
      const game = all[mode]
      return game ? { ...all, [mode]: change(game) } : all
    }),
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
  useEffect(() => {
    tabs.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [mode])

  const { atlas } = games
  useEffect(() => {
    if (atlas && atlas.results.length > 0 && isDaily(atlas.seed)) saveDaily(atlas)
  }, [atlas])

  const game = games[mode]
  const shown = game && game.phase !== 'guessing' ? game.results.at(-1)! : null
  const reveal = useMemo(() => shown && revealOf(shown), [shown])
  const activeTask = game?.phase === 'guessing' ? game.tasks[game.results.length] : null
  const editor = useMemo(() => {
    if (circle) return circleEditor(circle)
    if (activeTask?.kind !== 'formation') return null
    return formationEditor(activeTask.formation, placement ?? activeTask.formation.start)
  }, [activeTask, circle, placement])

  if (error) return <div className="message">{error}. Please reload the page.</div>

  const round = game ? currentRound(game) : 0
  const task = game?.tasks[round]
  const radiusMax = mode === 'budget' && game ? largestRadius(game) : MAX_RADIUS_KM
  const guessing = game?.phase === 'guessing'
  const result = game && !guessing ? game.results[round] : null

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
  const submit = async (guess: Guess) => {
    const late = new Promise<Countries>((resolve) => setTimeout(resolve, BORDERS_WAIT_MS, NO_COUNTRIES))
    const usesBorders = guess.kind === 'point' || guess.kind === 'population'
    const { match } = countries ?? (usesBorders ? await Promise.race([getBorders(cities!), late]) : NO_COUNTRIES)
    update((g) => submitGuess(g, guess, match))
    clearGuess()
  }
  const tapGlobe = (point: LngLat) => {
    if (!task) return
    if (mode === 'population') setDraft(point)
    else if (task.kind === 'formation') setPlacement({ ...(placement ?? task.formation.start), center: point })
    else if (task.kind === 'group' || mode === 'budget') {
      setCircle((c) => ({ radiusKm: Math.min(DEFAULT_RADIUS_KM[mode === 'budget' ? 'budget' : 'encircle'], radiusMax), handle: 90, ...c, center: point }))
    } else submit({ kind: 'point', point })
  }
  const dragHandle = (id: string, to: LngLat) => {
    if (task?.kind === 'formation') setPlacement((p) => dragFormation(task.formation, p ?? task.formation.start, id, to))
    else setCircle((c) => c && dragCircle(c, id, to, MIN_RADIUS_KM, radiusMax))
  }
  const circlePanel = {
    radiusKm: circle?.radiusKm ?? null, min: MIN_RADIUS_KM, max: radiusMax,
    onRadius: (radiusKm: number) => setCircle((c) => c && { ...c, radiusKm }),
    onConfirm: () => circle && submit({ kind: 'circle', circle: { center: circle.center, radiusKm: circle.radiusKm } }),
  }
  const playAgain = () => {
    update(() => newGame(mode, cities!, features, randomSeed()))
    clearGuess()
  }
  const startDrawing = () => {
    setRegion(null)
    setHint(null)
    setDrawTool(true)
  }

  return (
    <>
      <Suspense fallback={<div className="globe-placeholder" />}>
        <Globe
          canDraw={mode === 'confidence'}
          roundKey={`${mode}-${game?.seed}-${round}`}
          guessing={guessing ?? false}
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
          borders={countries?.lines ?? NO_COUNTRIES.lines}
          onReady={globeReady}
        />
      </Suspense>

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
          {game && game.phase !== 'finished' && (
            <span>Round {round + 1}/{game.tasks.length} · {ROUND_MULTIPLIERS[round]}×</span>
          )}
          {game && <><strong>{totalScore(game)}</strong><small>/ {maxScore(game)}</small></>}
        </div>
        {!game && <h1>Loading…</h1>}
        {game && task && game.phase !== 'finished' && <h1><Title task={task} withFlag={mode === 'classic'} /></h1>}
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
        {mode === 'population' && game && guessing && draft && range && (
          <PopulationPicker key={`${game.seed}-${round}`} range={range} onConfirm={(population) => submit({ kind: 'population', point: draft, population })} />
        )}
        {mode === 'budget' && game && guessing && (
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
        {task?.kind === 'group' && guessing && (
          <CirclePanel {...circlePanel}>
            <Chips title="Inside" kind="in" items={task.group.include.map((city) => ({ city }))} />
            {task.group.exclude.length > 0 && (
              <Chips title="Keep out" kind="out" items={task.group.exclude.map((city) => ({ city }))} />
            )}
          </CirclePanel>
        )}
        {task?.kind === 'formation' && guessing && (
          <div className="toolbar">
            <p>Drag ✥ to move · drag a city to turn and resize</p>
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

        {game?.phase === 'revealed' && result && (
          <ResultCard
            result={result}
            last={round === game.tasks.length - 1}
            onNext={() => update(advance)}
          />
        )}
      </div>
      {game?.phase === 'finished' && (
        <Summary key={game.seed} game={game} onPlayAgain={playAgain} />
      )}
    </>
  )
}
