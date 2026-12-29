# Geo Mapper

A browser geography game inspired by [MapTap](https://maptap.gg/): find five cities on a satellite globe.

- **Classic**: tap where you think the city is. The closer, the more points.
- **Confidence**: draw a loop around where you think it is. Smaller loops are worth more, if they catch the city.

Everything runs in the browser; there is no server.

## Run it

```sh
pnpm install
pnpm dev            # http://localhost:5173
pnpm test
pnpm build          # static site in dist/, works under any sub-path
pnpm build:cities   # regenerate public/data/cities.csv from GeoNames
```

Add `?seed=anything` to the address to give everyone the same first game.

## Where things are

| File | What it does |
| --- | --- |
| `src/game/scoring.ts` | Every scoring constant and formula |
| `src/game/cities.ts` | Which cities appear in which round |
| `src/game/geo.ts` | Distances, areas, cleaning up drawn loops |
| `src/game/state.ts` | Game flow; `RoundResult` is the record to log later |
| `src/components/Globe.tsx` | The globe, tapping and drawing |
| `scripts/build-cities.mjs` | City selection rules and exclusions |

## Scoring

Each round is worth 0-100, multiplied by 1, 1, 2, 3 and 3, for a maximum of 1000.

- Classic: `100 * exp(-distance / 4643 km)`
- Confidence, city inside: `100 * exp(-r / 3000 km)`, where `r` is the radius of a circle with the same area
- Confidence, city outside: the same value `* 0.6 * exp(-distance to edge / 2000 km)`

## Data

- Cities: [GeoNames](https://www.geonames.org), CC BY 4.0. City populations there vary in quality, especially in China and India.
- Imagery: NASA EOSDIS GIBS (Blue Marble) and [Sentinel-2 cloudless](https://s2maps.eu) by EOX.
- Borders: Natural Earth, via `world-atlas`.
