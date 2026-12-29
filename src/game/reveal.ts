import type { Feature } from './atlas'
import { circleRing, greatCircle, type LngLat } from './geo'
import { placed } from './groups'
import type { RoundResult } from './state'

export interface Pin {
  at: LngLat
  kind: 'guess' | 'right' | 'avoid' | 'wrong'
  label?: string
}

/** Everything the globe shows once a round has been answered. */
export interface Reveal {
  pins: Pin[]
  /** Dashed lines from the answer to the right place. */
  lines: LngLat[][]
  /** The player's area. */
  ring: LngLat[] | null
  /** The right answer, if it is a shape. */
  answer: { shape: Feature['shape']; parts: LngLat[][] } | null
  /** The camera must show all of these. */
  fit: LngLat[]
}

export function revealOf({ task, guess, gaps, wrong }: RoundResult): Reveal {
  const pins: Pin[] = []
  const ring = guess.kind === 'region' ? guess.region.ring
    : guess.kind === 'circle' ? circleRing(guess.circle)
      : guess.kind === 'placement' && task.kind === 'formation' ? placed(task.formation, guess.placement) : null
  let answer: Reveal['answer'] = null
  const fit: LngLat[] = [...(ring ?? [])]

  if (guess.kind === 'point' || guess.kind === 'population') pins.push({ at: guess.point, kind: 'guess' })
  if (task.kind === 'city') pins.push({ at: task.city.location, kind: 'right', label: task.city.name })
  if (task.kind === 'formation') {
    ring!.forEach((at) => pins.push({ at, kind: 'guess' }))
    task.formation.cities.forEach((c) => pins.push({ at: c.location, kind: 'right', label: c.name }))
  }
  if (task.kind === 'group') {
    const { include, exclude, best } = task.group
    const mark = (kind: Pin['kind']) => (c: (typeof include)[number]) =>
      pins.push(wrong!.includes(c.id) ? { at: c.location, kind: 'wrong', label: `✗ ${c.name}` } : { at: c.location, kind, label: c.name })
    exclude.forEach(mark('avoid'))
    include.forEach(mark('right'))
    answer = { shape: 'line', parts: [[...circleRing(best), circleRing(best)[0]]] }
  }
  if (task.kind === 'feature') {
    const { shape, parts, name } = task.feature
    // Without a gap the tap itself is on the feature.
    const at = gaps[0]?.to ?? (guess.kind === 'point' ? guess.point : parts[0][0])
    if (gaps.length) pins.push({ at, kind: 'right', label: sentence(name) })
    else pins[0].label = sentence(name)
    if (shape !== 'point') answer = { shape, parts }
    fit.push(...parts.flat())
  }
  fit.push(...pins.map((p) => p.at))
  return { pins, lines: gaps.map((g) => greatCircle(g.from, g.to)), ring, answer, fit }
}

/** "the Nile" at the start of a line. */
export const sentence = (name: string) => name[0].toUpperCase() + name.slice(1)
