# How the scoring was chosen

## What other games do

| Game | Rule | 500 km | 1000 km | 2000 km | 5000 km |
| --- | --- | --- | --- | --- | --- |
| [MapTap](https://maptap.gg/faq) | 100 within 22 km, then exponential. Right country lifts to at least 25, right continent to at least 10, capped at 80 | 90 | 81 | 65 | 34 |
| [GeoGuessr](https://arxiv.org/abs/2307.05845) (world map, reverse-engineered) | `5000 * exp(-d / 1492.7 km)`, shown here out of 100 | 72 | 51 | 26 | 4 |
| [GeoSports](https://geosports.app/how-it-works) | Harsh at first, soft at long range; later questions count x2 and x3 | - | - | - | - |
| **Geo Mapper**, without bonus | 100 within 25 km, then `exp(-d / 2000 km)` | 79 | 61 | 37 | 8 |

For the confidence mode, [Greenberg's work on calibration training](https://arxiv.org/abs/1808.07501)
recommends a fixed best score, more points for a narrower range when you are right, and
losses that grow with how far off you are. It also measures quantities like populations by
ratio (orders of magnitude) instead of by difference.

## Principles taken from that

1. A perfect 100 must be reachable: close enough is exact.
2. Points should differ most where players actually land, not all sit at 80-100.
3. Knowing something (the right country) should never feel worthless.
4. Being honest about uncertainty should be the best strategy.

## The rules

**Location** (Classic, and half of Population): the curve above, plus MapTap's country and
continent bonus. MapTap's own curve is very flat: a miss by 2000 km still earns 65.
GeoGuessr's suits photos with clues, and leaves little for a far miss. Ours sits between.

**Population**: within 10% is 100. After that only the ratio counts:

| Off by a factor of | 1.25 | 1.5 | 2 | 3 | 5 | 10 |
| --- | --- | --- | --- | --- | --- | --- |
| Points | 94 | 81 | 61 | 38 | 19 | 7 |

**Confidence**: with the city inside, points depend on the area:

| About the size of | Circle of 100 km radius | Germany | France | India | Europe | Africa |
| --- | --- | --- | --- | --- | --- | --- |
| Points | 96 | 80 | 75 | 41 | 17 | 3 |

Just missing keeps 80% of that, and what is left halves 250 km from the edge, then fades
ever more slowly. In simulations, the best circle for a player who is typically off by 100,
300 or 600 km has a radius of 2, 1.5 and 1.25 times that distance. Always drawing tiny
circles does clearly worse.

**Budget**: 4,000 km of circle radius for five cities, all shown in advance. Catching the city
earns 60 points, plus up to 40 for the share of the whole budget that was not spent on it:

| Radius | 25 km | 400 km | 800 km (an even share) | 2,000 km | 4,000 km |
| --- | --- | --- | --- | --- | --- |
| Points if inside | 100 | 96 | 92 | 80 | 60 |

Catching matters most, so the radius belongs where you are unsure, and where the multiplier is
high. A miss earns half of what a Classic tap at that distance from the edge would.

**Encircle**: `100 x (share of cities caught)² x 0.7 per city that should be outside x size`.
Size is 1 up to 1.1 times the smallest possible radius, then falls in proportion: twice the
perfect radius halves the score. The smallest circle is calculated exactly. Cities to
keep out are always at least 20% of its radius beyond the edge, so 100 is always possible.

**Atlas**: the location curve, without country bonus for anything but cities. The distance is
to the nearest point of a river, or 0 anywhere inside a lake, sea, desert, range or island.

**Constellations**: the average of the location curve for the three cities.

**Rounds** count x1, x1, x1, x2, x3, so a perfect game is 800.
