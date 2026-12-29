# Geo Mapper

A browser geography game inspired by [MapTap](https://maptap.gg/): find five cities on a satellite globe.

- **Classic**: tap where you think the city is. The closer, the more points.
- **Confidence**: draw a loop around where you think it is. Smaller loops are worth more, if they catch the city.
- **Population**: tap the city, then guess how many people live there.
- **Budget**: catch five cities in circles, with one shared amount of radius for all of them.
- **Encircle**: match the smallest circle around a group of cities, while keeping others out.
- **Atlas**: a daily set of five rivers, lakes, mountains, deserts, islands, seas or landforms.
- **Constellations**: move, turn and resize a triangle of three cities until it fits the map.

Everything runs in the browser; there is no server.

## Run it

```sh
pnpm install
pnpm dev            # http://localhost:5173
pnpm dev:phone      # built version, reachable from your phone on the same Wi-Fi
pnpm test
pnpm build          # static site in dist/, works under any sub-path
pnpm build:cities   # regenerate public/data/cities.csv from GeoNames
pnpm build:atlas    # regenerate public/data/atlas.json from Natural Earth (--list prints details)
```

If the project is in a synced folder such as Google Drive, syncing can make `pnpm dev` reload the
page now and then. `pnpm dev:phone` does not watch files, so run it again after a change.

Add `?seed=anything` to the address to give everyone the same first game, and `&mode=confidence` to open a tab directly.

## Publishing

Every push to `main` is tested, built and published to GitHub Pages by
`.github/workflows/deploy.yml`, at <https://geomapper.vieweg.at>. The address is set in the
repository under Settings > Pages, and in the DNS of vieweg.at as a CNAME from `geomapper` to
`majvie.github.io`.

## Where things are

| File | What it does |
| --- | --- |
| `src/game/scoring.ts` | Every scoring constant and formula |
| `src/game/cities.ts` | Which cities appear in which round |
| `src/game/geo.ts` | Distances, areas, cleaning up drawn loops |
| `src/game/state.ts` | Game flow; `RoundResult` is the record to log later |
| `src/game/countries.ts` | Country borders, and the right-country bonus |
| `src/game/groups.ts` | City groups for Encircle and Constellations, and their difficulty |
| `src/game/atlas.ts` | Atlas: picking features, distance to rivers and areas, the daily date |
| `src/game/daily.ts` | Remembers today's Atlas answers in the browser |
| `src/game/editor.ts` | Dragging circles and formations |
| `src/game/reveal.ts` | What the globe shows after an answer |
| `src/game/population.ts` | Population slider range and scale |
| `src/game/share.ts` | The WhatsApp and copy text |
| `src/components/Globe.tsx` | The globe, tapping and drawing |
| `scripts/fame.csv` | How well known each city is, and its level 1-3; see [docs/difficulty.md](docs/difficulty.md) |
| `scripts/populations.csv` | Population, year and source per city; edit this to correct one |
| `scripts/atlas-features.mjs` | The Atlas places and hints; edit this to add places |
| `scripts/atlas-fame.csv` | How well known each Atlas place is, and its level 1-3 |
| `scripts/build-cities.mjs` | City selection rules and exclusions |

## Scoring

Every answer is worth 0-100 points, and rounds count x1, x1, x1, x2, x3, so a perfect game is 800.
[docs/scoring.md](docs/scoring.md) has the rules, how other games do it, and why these numbers.

## Data

The imagery and city licences require credit. It is shown on the results screen; please keep it.

- Cities: [GeoNames](https://www.geonames.org), CC BY 4.0.
- Populations: mostly Wikipedia and Wikidata, with year; see [docs/populations.md](docs/populations.md).
- Imagery: NASA EOSDIS GIBS (Blue Marble) and [Sentinel-2 cloudless](https://s2maps.eu) by EOX.
- Difficulty: page views from the [Wikimedia dumps](https://dumps.wikimedia.org/other/pageviews/), public domain.
- Flags: [flag-icons](https://github.com/lipis/flag-icons), MIT.
- `public/tiles`: the zoomed-out globe from NASA GIBS, stored here so that it shows at once.
- Borders: Natural Earth, via `world-atlas`. Atlas shapes: Natural Earth directly (public domain).
