// Builds public/data/cities.csv from GeoNames (CC BY 4.0). Run: pnpm build:cities
//
// Selection rules:
//   1. every city with a population of 1,000,000 or more
//   2. for countries with no such city: their 5 largest cities of 50,000 or more
//   3. every national capital, whatever its size
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'

const BASE = 'https://download.geonames.org/export/dump/'
const CACHE = new URL('../.cache/', import.meta.url)
const OUT = new URL('../public/data/cities.csv', import.meta.url)

const MILLION = 1_000_000
const FALLBACK_MIN = 50_000
const FALLBACK_COUNT = 5

// GeoNames also covers dependent territories. The fallback and capital rules only
// apply to countries, so these are left out of them (million-cities always count).
const TERRITORIES = new Set(
  ('AI AN AQ AS AW AX BL BM BQ BV CC CK CS CW CX EH FK FO GF GG GI GL GP GS GU HK HM IM IO JE KY ' +
    'MF MO MP MQ MS NC NF NU PF PM PN PR RE SH SJ SX TC TF TK UM VG VI WF YT').split(' '),
)

// City districts, duplicates, and entries whose population is really that of a
// whole surrounding region. GeoNames ids.
const EXCLUDED = new Set([
  5110302, 5133273, 5125771, 5110266, // New York boroughs
  1798524, 1800480, 1816917, 1794035, 1806508, 1797798, 1798439, 1787375, 13608002, 1787957, // Shanghai districts
  13308620, // Bao'an (Shenzhen)
  3526683, 3514674, // Mexico City boroughs
  2422488, // Camayenne (Conakry)
  2293521, // Abobo (Abidjan)
  7802746, // Sadr City (Baghdad)
  1262111, // Najafgarh (Delhi)
  1259652, // Pimpri (duplicate of Pimpri-Chinchwad)
  1793036, 1802875, 1798425, // Chengtangcun, Guankou, Puyang (Zhejiang): regional totals
  1261162, 1642548, 1183460, 12165956, // Nowrangapur, Jepara, Bannu, Kallakurichi: regional totals
  1786455, 7602670, // Yishui, Zhucheng: county totals
  1272423, // Dombivali (one municipality with Kalyan)
  1808316, // Heshan (Yiyang)
  833262, // Čair (Skopje)
  1931681, // Victoria (Hong Kong)
])
const EXCLUDED_NAMES = new Set(['Hanjishart', 'Rasapūdipalem', 'Malingao', 'Budta'])

// GeoNames flags no capital for these two. Ramallah is the administrative seat.
// How well known each city is; see docs/difficulty.md.
const FAME = new Map(
  (await readFile(new URL('fame.csv', import.meta.url), 'utf8')).trim().split('\n').slice(1).map((line) => {
    const [, id, fame, level] = line.match(/^(\d+),.*,(\d+),(\d)(?:,[^,]*)?$/)
    return [Number(id), { fame: Number(fame), level: Number(level) }]
  }),
)
const EXTRA_CAPITALS = new Set([281184 /* Jerusalem */, 282239 /* Ramallah */])

// Populations in GeoNames are often old and undated. scripts/populations.csv has newer
// figures with their year and source; docs/populations.md explains how it was made.
const POPULATIONS = new Map(
  (await readFile(new URL('populations.csv', import.meta.url), 'utf8')).trim().split('\n').slice(1).map((line) => {
    const [, id, population, year] = line.match(/^(\d+),.*,[A-Z]{2},(\d+),(\d*),[^,]*$/)
    return [Number(id), { population: Number(population), year }]
  }),
)

const RENAMED_CITIES = { Köln: 'Cologne' }
const RENAMED_COUNTRIES = { 'Palestinian Territory': 'Palestine' }

async function download(name) {
  const file = new URL(name, CACHE)
  if (!existsSync(file)) {
    const res = await fetch(BASE + name)
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
    await mkdir(CACHE, { recursive: true })
    await writeFile(file, Buffer.from(await res.arrayBuffer()))
  }
  return readFile(file)
}

const rows = (text) =>
  text.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.replace(/\r$/, '').split('\t'))

const [zip, countryFile, regionFile] = await Promise.all(
  ['cities15000.zip', 'countryInfo.txt', 'admin1CodesASCII.txt'].map(download),
)

const countries = new Map(
  rows(countryFile.toString()).map((c) => [
    c[0],
    { name: RENAMED_COUNTRIES[c[4]] ?? c[4], continent: c[8], shape: c[0] === 'XK' ? 'Kosovo' : c[2] },
  ]),
)
const regions = new Map(rows(regionFile.toString()).map((r) => [r[0], r[1]]))

const all = rows(strFromU8(unzipSync(zip)['cities15000.txt']))
  .map((r) => ({
    id: Number(r[0]),
    name: RENAMED_CITIES[r[1]] ?? r[1],
    lat: Number(r[4]),
    lng: Number(r[5]),
    feature: r[7],
    code: r[8],
    region: regions.get(`${r[8]}.${r[10]}`),
    population: POPULATIONS.get(Number(r[0]))?.population ?? Number(r[14]),
    year: POPULATIONS.get(Number(r[0]))?.year ?? '',
    // A city that is new to the list counts as little known until it is graded.
    ...(FAME.get(Number(r[0])) ?? { fame: 1, level: 3 }),
    capital: (r[7] === 'PPLC' && !TERRITORIES.has(r[8])) || EXTRA_CAPITALS.has(Number(r[0])),
  }))
  // PPLX = section of a populated place; PPLH/PPLQ/PPLW = historical or abandoned
  .filter((c) => !['PPLX', 'PPLH', 'PPLQ', 'PPLW'].includes(c.feature))
  .filter((c) => !EXCLUDED.has(c.id) && !EXCLUDED_NAMES.has(c.name))
  .sort((a, b) => b.population - a.population)
  // Some places are listed twice; keep the larger entry.
  .filter((c, _, list) => list.find((o) => o.name === c.name && o.code === c.code && o.region === c.region) === c)

const selected = new Set(all.filter((c) => c.population >= MILLION || c.capital))
for (const code of countries.keys()) {
  if (TERRITORIES.has(code)) continue
  const cities = all.filter((c) => c.code === code)
  if (cities.some((c) => c.population >= MILLION)) continue
  cities.filter((c) => c.population >= FALLBACK_MIN).slice(0, FALLBACK_COUNT).forEach((c) => selected.add(c))
}

// Two "Suzhou, China" would be unfair, so same-named cities also get their region.
const label = (c) => `${c.name}|${c.code}`
const seen = Map.groupBy(selected, label)
const displayName = (c) => (seen.get(label(c)).length > 1 && c.region ? `${c.name} (${c.region})` : c.name)

const csv = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v))
// country_shape is the country's id in the world-atlas border file (its ISO number).
const header = ['id', 'name', 'country', 'country_code', 'continent', 'lat', 'lng', 'population', 'is_capital', 'country_shape', 'population_year', 'level', 'fame']
const body = [...selected]
  .sort((a, b) => b.population - a.population || a.id - b.id)
  .map((c) => {
    const country = countries.get(c.code)
    return [c.id, displayName(c), country.name, c.code, country.continent, c.lat, c.lng, c.population, c.capital ? 1 : 0, country.shape, c.year, c.level, c.fame]
  })

await mkdir(new URL('.', OUT), { recursive: true })
await writeFile(OUT, [header, ...body].map((r) => r.map(csv).join(',')).join('\n') + '\n')

const sovereign = [...countries.keys()].filter((c) => !TERRITORIES.has(c))
const capitals = new Set([...selected].filter((c) => c.capital).map((c) => c.code))
console.log(`${selected.size} cities, ${new Set([...selected].map((c) => c.code)).size} countries and territories`)
console.log(`${capitals.size}/${sovereign.length} countries have a capital; missing: ${sovereign.filter((c) => !capitals.has(c)).join(' ') || 'none'}`)
