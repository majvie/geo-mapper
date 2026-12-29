# Geo Mapper

A browser geography game inspired by [MapTap](https://maptap.gg/): find five cities on a satellite globe.

- **Classic**: tap where you think the city is. The closer, the more points.
- **Confidence**: draw a loop around where you think it is. Smaller loops are worth more, if they catch the city.
- **Population**: tap the city, then guess how many people live there.

Everything runs in the browser; there is no server.

## Run it

```sh
pnpm install
pnpm dev            # http://localhost:5173
pnpm dev:phone      # built version, reachable from your phone on the same Wi-Fi
pnpm test
pnpm build          # static site in dist/, works under any sub-path
pnpm build:cities   # regenerate public/data/cities.csv from GeoNames
```

If the project is in a synced folder such as Google Drive, syncing can make `pnpm dev` reload the
page now and then. `pnpm dev:phone` does not watch files, so run it again after a change.

Add `?seed=anything` to the address to give everyone the same first game, and `&mode=confidence` to open a tab directly.

## Where things are

| File | What it does |
| --- | --- |
| `src/game/scoring.ts` | Every scoring constant and formula |
| `src/game/cities.ts` | Which cities appear in which round |
| `src/game/geo.ts` | Distances, areas, cleaning up drawn loops |
| `src/game/state.ts` | Game flow; `RoundResult` is the record to log later |
| `src/game/countries.ts` | Country borders, and the right-country bonus |
| `src/game/population.ts` | Population slider range and scale |
| `src/game/share.ts` | The WhatsApp and copy text |
| `src/components/Globe.tsx` | The globe, tapping and drawing |
| `scripts/populations.csv` | Population, year and source per city; edit this to correct one |
| `scripts/build-cities.mjs` | City selection rules and exclusions |

## Scoring

Every answer is worth 0-100 points, and rounds count x1, x1, x1, x2, x3, so a perfect game is 800.
[docs/scoring.md](docs/scoring.md) has the rules, how other games do it, and why these numbers.

## Data

The imagery and city licences require credit. It is shown on the results screen; please keep it.

- Cities: [GeoNames](https://www.geonames.org), CC BY 4.0.
- Populations: mostly Wikipedia and Wikidata, with year; see [docs/populations.md](docs/populations.md).
- Imagery: NASA EOSDIS GIBS (Blue Marble) and [Sentinel-2 cloudless](https://s2maps.eu) by EOX.
- Borders: Natural Earth, via `world-atlas`.
