import { mesh, feature } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import type { City } from './cities'
import { unwrap, type LngLat } from './geo'
import type { PlaceMatch } from './scoring'

export interface Countries {
  /** Border lines, ready to draw. */
  lines: LngLat[][]
  /** Whether a point is on land in the city's country, or at least on its continent. */
  match: (point: LngLat, city: City) => PlaceMatch | null
}

/** Used when the borders cannot be loaded: the game works, just without the bonus. */
export const NO_COUNTRIES: Countries = { lines: [], match: () => null }

/** Areas the map draws separately, by the ISO number of the country GeoNames lists them under. */
const ALIASES: Record<string, string> = { Somaliland: '706', 'N. Cyprus': '196' }

interface Shape {
  code: string
  polygons: { rings: LngLat[][]; west: number; east: number; south: number; north: number }[]
}

function insideRings([x, y]: LngLat, rings: LngLat[][]): boolean {
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}

export function readCountries(topology: Topology, cities: City[]): Countries {
  const collection = topology.objects.countries as GeometryCollection<{ name: string }>
  const shapes: Shape[] = feature(topology, collection).features.map((f) => {
    const g = f.geometry
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
    return {
      code: String(f.id ?? ALIASES[f.properties.name] ?? f.properties.name),
      polygons: polygons.map((polygon) => {
        const rings = polygon.map((ring) => unwrap(ring as LngLat[]))
        const xs = rings[0].map((p) => p[0])
        const ys = rings[0].map((p) => p[1])
        return { rings, west: Math.min(...xs), east: Math.max(...xs), south: Math.min(...ys), north: Math.max(...ys) }
      }),
    }
  })
  const continents = new Map(cities.map((c) => [c.countryShape, c.continent]))

  const countryAt = ([lng, lat]: LngLat): string | null => {
    for (const { code, polygons } of shapes) {
      for (const p of polygons) {
        if (lat < p.south || lat > p.north) continue
        // Countries across the date line extend past +-180, so try every equivalent longitude.
        for (const x of [lng - 360, lng, lng + 360]) {
          if (x >= p.west && x <= p.east && insideRings([x, lat], p.rings)) return code
        }
      }
    }
    return null
  }

  return {
    lines: mesh(topology, collection).coordinates.map((line) => unwrap(line as LngLat[])),
    match: (point, city) => {
      const code = countryAt(point)
      if (!code) return null
      if (code === city.countryShape) return 'country'
      return continents.get(code) === city.continent ? 'continent' : null
    },
  }
}

export async function loadCountries(url: string, cities: City[]): Promise<Countries> {
  try {
    const res = await fetch(url)
    if (!res.ok) return NO_COUNTRIES
    return readCountries(await res.json(), cities)
  } catch {
    return NO_COUNTRIES
  }
}
