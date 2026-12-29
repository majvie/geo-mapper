# Where the populations come from

GeoNames, which provides the city list and coordinates, often has old population figures
without a date (Vienna was listed with 1.69 million instead of 2.03 million).
`scripts/populations.csv` replaces them, with a year and source for each city. It was
put together in December 2026 from:

- **Wikipedia** infoboxes, which usually quote the national statistics office
- **Wikidata**, matched by GeoNames id or by name and location
- **2020 Chinese census**, urban population only, from Wikipedia's list of Chinese cities.
  The usual totals for Chinese cities cover whole prefectures, including countryside.

The newest figure was accepted automatically when it agreed with a second source. About
120 conflicts were settled by hand, mostly where one source meant a different area than
the city: a whole state or country, a single district, or the wider metropolitan area.

## Limits

- Numbers are for the city itself where possible, not the metropolitan area. Countries draw
  city limits differently, so figures are not perfectly comparable.
- India has had no census since 2011, so many Indian figures are from that year.
- Where no better figure was found the GeoNames value is kept, without a year.
- The file does not update itself. To correct a city, edit its row (the first column is its
  GeoNames id) and run `pnpm build:cities`.
