import { FAME_POWER, pickWeighted, type Random } from './cities'
import { insideRings, nearestOnLine, type LngLat } from './geo'

export type FeatureKind = 'river' | 'lake' | 'mountain' | 'range' | 'desert' | 'island' | 'sea' | 'landform'

export interface Feature {
  id: string
  kind: FeatureKind
  /** How well known it is: 1 (most people), 2 (many) or 3 (few). */
  level: number
  /** Daily Wikipedia readers, which decides how often it appears within its level. */
  fame: number
  name: string
  /** Region shown instead of a country, such as "East Africa". */
  hint: string
  shape: 'point' | 'line' | 'area'
  /** Lines, outlines, or a single point. */
  parts: LngLat[][]
}

export const KIND_LABELS: Record<FeatureKind, string> = {
  river: 'river', lake: 'lake', mountain: 'mountain', range: 'mountain range',
  desert: 'desert', island: 'island', sea: 'sea or bay', landform: 'landform',
}

let loading: Promise<Feature[]> | null = null
/** Downloads the features once; later calls get the same ones. */
export const loadFeatures = () => (loading ??= download().catch((e) => {
  loading = null
  throw e
}))

async function download(): Promise<Feature[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/atlas.json`)
  if (!res.ok) throw new Error(`Could not load the Atlas features (HTTP ${res.status})`)
  return res.json()
}

/** The closest place that belongs to the feature. Anywhere within an area is at distance 0. */
export function nearestOnFeature(feature: Feature, point: LngLat): { point: LngLat; km: number } {
  if (feature.shape === 'area' && feature.parts.some((ring) => insideRings(point, [ring]))) return { point, km: 0 }
  return feature.parts
    .map((part) => nearestOnLine(feature.shape === 'area' ? [...part, part[0]] : part, point))
    .reduce((a, b) => (b.km < a.km ? b : a))
}

/** How hard each round is: the harder, the more it counts. */
export const ROUND_LEVELS = [1, 1, 1, 2, 3]

/** Five natural features of five different kinds, the better known ones more often. */
export function pickAtlas(features: Feature[], random: Random): Feature[] {
  const picked: Feature[] = []
  for (const level of ROUND_LEVELS) {
    const pool = features.filter((f) => f.level === level && picked.every((p) => p.kind !== f.kind))
    // Kinds with many features are held back, so that islands do not crowd out deserts.
    const weight = (f: Feature) => f.fame ** FAME_POWER / Math.sqrt(pool.filter((p) => p.kind === f.kind).length)
    picked.push(pickWeighted(pool, weight, random))
  }
  return picked
}

/** The Atlas game of the day has the local date as its seed. */
export const today = () => new Date().toLocaleDateString('sv-SE')
export const isDaily = (seed: string) => /^\d{4}-\d\d-\d\d$/.test(seed)
