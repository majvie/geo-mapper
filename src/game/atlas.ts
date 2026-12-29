import { draw, type City, type Random } from './cities'
import { insideRings, nearestOnLine, type LngLat } from './geo'

export type FeatureKind = 'river' | 'lake' | 'mountain' | 'range' | 'desert' | 'island' | 'sea' | 'landform'

export interface Feature {
  id: string
  kind: FeatureKind
  /** 1 (famous) to 3 (hard). */
  level: number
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

export async function loadFeatures(): Promise<Feature[]> {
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

/** How hard each round is. */
export const ROUND_LEVELS = [1, 1, 2, 2, 3]
const CITY_LEVELS: ((c: City) => boolean)[] = [
  (c) => c.population >= 4e6,
  (c) => c.population >= 1.5e6 && c.population < 4e6,
  (c) => c.population < 1.5e6,
]

/** Five things of five different kinds, one of which may be a city. */
export function pickAtlas(features: Feature[], cities: City[], random: Random): (Feature | City)[] {
  const kinds: (FeatureKind | 'city')[] = [...(Object.keys(KIND_LABELS) as FeatureKind[]), 'city']
  return ROUND_LEVELS.map((level) => {
    const [kind] = kinds.splice(Math.floor(random() * kinds.length), 1)
    if (kind === 'city') return draw(cities.filter(CITY_LEVELS[level - 1]), 1, random)[0]
    const pool = features.filter((f) => f.kind === kind && f.level === level)
    return pool[Math.floor(random() * pool.length)]
  })
}

/** The Atlas game of the day has the local date as its seed. */
export const today = () => new Date().toLocaleDateString('sv-SE')
export const isDaily = (seed: string) => /^\d{4}-\d\d-\d\d$/.test(seed)
