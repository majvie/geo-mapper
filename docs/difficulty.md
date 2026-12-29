# How difficulty is decided

There is no server, so the game cannot learn from its players how hard a place is. It uses the
next best thing: how many people read about a place on **Wikipedia**.

For every city, `scripts/fame.csv` has:

- **fame**: about how many people read its article per day. It is counted from Wikimedia's
  public hourly files for eight hours spread over 2026, without the highest and lowest hour, for
  the English (counted twice), German, French and Spanish editions, combined as a geometric mean.
  Four languages keep it from being only an American, or only a European, view.
- **level**: 1 (most players know roughly where it is), 2 (many do) or 3 (few do). It follows
  from fame (330 or more, 95 or more, below), with corrections by hand marked in the last column. Readers are not the same as
  players who can find a place: some articles are read for other reasons, such as a football club or a war.

The Atlas features work the same way, in `scripts/atlas-fame.csv`. Natural features have fewer
readers than cities, so their levels start at 230 and 90.

To change how hard a place is, edit its level and run `pnpm build:cities` or `pnpm build:atlas`.

## Where the levels are used

| Round | Counts | City modes | Atlas |
| --- | --- | --- | --- |
| 1-3 | x1 | level 1 in Europe, the US, Canada or South America | level 1 |
| 4 | x2 | level 1 in the rest of the world, or level 2 anywhere | level 2 |
| 5 | x3 | level 3, anywhere | level 3 |

Within a level, the chance of a city or feature grows with its fame, so truly obscure ones are possible but rare.
Encircle and Constellations need several cities at once and only use levels 1 and 2.
