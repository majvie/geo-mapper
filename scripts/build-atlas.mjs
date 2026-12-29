// Builds public/data/atlas.json: the rivers, lakes, mountains and so on of the Atlas
// mode, with their shapes from Natural Earth (public domain). Run: pnpm build:atlas
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { FEATURES } from './atlas-features.mjs'

const SOURCE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson'
const CACHE = new URL('../.cache/', import.meta.url)
const OUT = new URL('../public/data/atlas.json', import.meta.url)
const REGIONS = 'ne_10m_geography_regions_polys'
/** Which file each kind comes from, and how precise its shapes need to be, in degrees. */
const KINDS = {
  river: ['ne_10m_rivers_lake_centerlines', 0.04],
  lake: ['ne_10m_lakes', 0.02],
  mountain: ['ne_10m_geography_regions_elevation_points', 0],
  range: [REGIONS, 0.1],
  desert: [REGIONS, 0.1],
  island: [REGIONS, 0.04],
  sea: ['ne_10m_geography_marine_polys', 0.08],
  landform: [REGIONS, 0.06],
}

async function load(file) {
  const cached = new URL(`${file}.geojson`, CACHE)
  await access(cached).catch(async () => {
    const res = await fetch(`${SOURCE}/${file}.geojson`)
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
    await mkdir(CACHE, { recursive: true })
    await writeFile(cached, await res.text())
  })
  return JSON.parse(await readFile(cached, 'utf8')).features.map((f) => ({
    geometry: f.geometry,
    props: Object.fromEntries(Object.entries(f.properties).map(([k, v]) => [k.toLowerCase(), v])),
  }))
}

/** Douglas-Peucker: drops points that lie closer than `tolerance` to the simplified line. */
function simplify(points, tolerance) {
  const keep = new Set([0, points.length - 1])
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [x1, y1] = points[a]
    const [dx, dy] = [points[b][0] - x1, points[b][1] - y1]
    let [far, max] = [0, tolerance]
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [points[i][0] - x1, points[i][1] - y1]
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
      const d = Math.hypot(px - t * dx, py - t * dy)
      if (d > max) [far, max] = [i, d]
    }
    if (far) {
      keep.add(far)
      stack.push([a, far], [far, b])
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => points[i].slice(0, 2).map((x) => Math.round(x * 100) / 100))
}

const extent = (points) => [
  Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])),
  Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1])),
]
const area = (ring) => Math.abs(ring.reduce((s, [x, y], i) => {
  const [u, v] = ring[(i + 1) % ring.length]
  return s + x * v - u * y
}, 0)) / 2

/** How well known each feature is; see docs/difficulty.md. */
const FAME = new Map(
  (await readFile(new URL('atlas-fame.csv', import.meta.url), 'utf8')).trim().split('\n').slice(1).map((line) => {
    const [id, , fame, level] = line.split(',')
    return [id, { fame: Number(fame), level: Number(level) }]
  }),
)

const files = [...new Set(Object.values(KINDS).map(([file]) => file))]
const data = Object.fromEntries(await Promise.all(files.map(async (f) => [f, await load(f)])))
const out = []
const problems = []

for (const [kind, list] of Object.entries(FEATURES)) {
  const [file, tolerance] = KINDS[kind]
  for (const [name, hint, names, box, extra] of list) {
    const parts = data[file]
      .filter(({ props }) => [props.name, props.name_en, props.label].some((n) => names.some((m) => m.toLowerCase() === n?.toLowerCase().replace(/\s+/g, ' '))))
      .flatMap(({ geometry: { type, coordinates: c } }) =>
        type === 'Point' ? [[c]] : type === 'LineString' ? [c] : type === 'MultiLineString' ? c
          : type === 'Polygon' ? [c[0]] : c.map((polygon) => polygon[0]))
      .filter((part) => {
        if (!box) return true
        const [w, s, e, n] = extent(part)
        return w >= box[0] && s >= box[1] && e <= box[2] && n <= box[3]
      })
    if (extra) parts.push(extra)
    if (!parts.length) {
      problems.push(`${kind}: ${name} not found`)
      continue
    }
    const shape = kind === 'river' ? 'line' : kind === 'mountain' ? 'point' : 'area'
    // Specks around a main shape only cost space.
    const biggest = Math.max(...parts.map(area))
    const kept = shape === 'area' ? parts.filter((p) => area(p) >= biggest * 0.01) : shape === 'point' ? parts.slice(0, 1) : parts
    const id = `${kind}-${name.replace(/^(the |Lake |Mount )/, '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-')}`
    // A new feature counts as little known until it is graded.
    const { fame, level } = FAME.get(id) ?? { fame: 1, level: 3 }
    out.push({
      id, kind, level, fame, name, hint, shape,
      parts: kept.map((p) => (shape === 'point' ? [p[0].slice(0, 2)] : simplify(p, tolerance)))
        .filter((p) => shape !== 'area' || p.length >= 4),
    })
  }
}
if (process.argv.includes('--list')) {
  for (const f of out) console.log(f.id, f.parts.length, 'parts', f.parts.flat().length, 'points', extent(f.parts.flat()).map((x) => x.toFixed(1)).join(' '))
}
await writeFile(OUT, `[\n${out.map((f) => JSON.stringify(f)).join(',\n')}\n]\n`)
console.log(`${out.length} features`)
if (problems.length) {
  console.error(problems.join('\n'))
  process.exitCode = 1
}
