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

**Budget**: 1,500 km of circle radius for five cities, all shown in advance. Inside the circle,
points depend on its size, on the same curve as Confidence:

| Radius | 25 km | 100 km | 300 km (an even share) | 600 km | 1,000 km |
| --- | --- | --- | --- | --- | --- |
| Points if inside | 100 | 96 | 83 | 63 | 42 |

Outside, that amount fades by `exp(-distance to the edge / 500 km)`. Like MapTap's distance
curve this has no cliff: just missing costs next to nothing. In simulations the best radius is
0.5 to 2 times the player's typical error, so the budget forces a choice.

**Encircle**: intersection over union of the player's circle and the smallest possible one.
90% overlap or more is 100 points, below that it is proportional. Every city that should
have stayed outside then takes 10% off. The smallest circle is calculated exactly. Cities to
keep out are at least 20% of its radius beyond the edge, so 100 is always possible.

**Atlas**: the location curve. The distance is to the nearest point of a river, or 0 anywhere
inside a lake, sea, desert, range or island.

**Constellations**: intersection over union of the two triangles, with the same 90% rule. Overlap
alone ignores which corner is which: a triangle turned half around still overlaps by 50%. So
the score is multiplied by the share of cities that are nearer to their own place than to the
place of another.

Typical scores in a simulation, by how far off a player usually is:

| Typical error | 100 km | 200 km | 300 km | 500 km | 800 km |
| --- | --- | --- | --- | --- | --- |
| Encircle | 94 | 81 | 70 | 48 | 32 |
| Constellations | 80 | 59 | 46 | 19 | 8 |

**Rounds** count x1, x1, x1, x2, x3, so a perfect game is 800. Which places come up in which
round is explained in [difficulty.md](difficulty.md).
