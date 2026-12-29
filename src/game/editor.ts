/** What the shapes that players adjust look like, and what dragging their handles does. */
import { bearing, circleRing, destination, distanceKm, greatCircle, type Circle, type LngLat } from './geo'
import { placed, type Formation, type Placement } from './groups'

export interface Handle {
  id: string
  at: LngLat
  kind: 'center' | 'edge' | 'city'
  label?: string
}

export interface Editor {
  handles: Handle[]
  /** Outline of the shape. */
  ring: LngLat[]
}

/** A circle being adjusted. `handle` is the direction in which its edge handle sits. */
export interface CircleDraft extends Circle {
  handle: number
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

export function circleEditor(c: CircleDraft): Editor {
  return {
    ring: circleRing(c),
    handles: [
      { id: 'center', kind: 'center', at: c.center },
      { id: 'edge', kind: 'edge', at: destination(c.center, c.handle, c.radiusKm) },
    ],
  }
}

export function dragCircle(c: CircleDraft, id: string, to: LngLat, min: number, max: number): CircleDraft {
  if (id === 'center') return { ...c, center: to }
  return { ...c, handle: bearing(c.center, to), radiusKm: clamp(distanceKm(c.center, to), min, max) }
}

export function formationEditor(f: Formation, placement: Placement): Editor {
  const points = placed(f, placement)
  return {
    ring: points.flatMap((p, i) => greatCircle(p, points[(i + 1) % points.length], 24).slice(0, -1)),
    handles: [
      { id: 'center', kind: 'center', at: placement.center },
      ...points.map((at, i): Handle => ({ id: String(i), kind: 'city', at, label: f.cities[i].name })),
    ],
  }
}

/** Dragging the centre moves the formation. Dragging a city turns it and, if allowed, resizes it. */
export function dragFormation(f: Formation, p: Placement, id: string, to: LngLat): Placement {
  if (id === 'center') return { ...p, center: to }
  if (f.moves === 'move') return p
  const { direction, km } = f.offsets[Number(id)]
  return {
    ...p,
    rotation: bearing(p.center, to) - direction,
    scale: f.moves === 'resize' ? clamp(distanceKm(p.center, to) / km, 0.25, 3) : p.scale,
  }
}

/** Slider position (0-1) to radius; every step changes it by the same percentage. */
export const radiusAt = (position: number, min: number, max: number) => min * (max / min) ** position
export const positionOf = (radius: number, min: number, max: number) => (max > min ? Math.log(radius / min) / Math.log(max / min) : 0)
