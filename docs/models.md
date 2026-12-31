# Models and sources

Where the figures of this plugin come from, and what is its own. The rest of the plugin
is described in the [README](../README.md).

## Reading the replays

| What | From | Licence |
| --- | --- | --- |
| Everything in the file: places, speeds, boost, clock, events | [boxcars](https://github.com/nickbabcock/boxcars) | MIT |
| Boost used, collected and stolen, speed, moves, place on the field, duels, passes, kick-offs, kinds of goals, expected goals | [subtr-actor](https://github.com/rlrml/subtr-actor) | MIT |

Expected goals are the model of subtr-actor, trained by its authors on ranked matches of
2 against 2. So they are not shown for other matches.

The start of the file, with the score and the statistics of the game, is read by this
plugin itself, from what boxcars tells of the format.

## Who holds the field

This is the **pitch control** of William Spearman, from football ("Beyond
Expected Goals", 2018). It tells how likely each team is to get a ball that goes to a
place, from when each player can be there and when the ball is.

- The formula, and how fast a player takes the ball (4.3), follow the open code of
  Laurie Shaw, [LaurieOnTracking](https://github.com/Friends-of-Tracking-Data-FoTD/LaurieOnTracking),
  under the MIT licence. It was written again for this plugin. The reaction time of
  football, 0.7 s, is left out, and its uncertainty of 0.45 s is 0.05 s here: a car goes
  where it is expected much more than a person.
- Where the ball goes by itself is worked out for the next 4 seconds, with
  [the bounces of smish.dev](https://www.smish.dev/rocket_league/ball_simulation_1) and
  the shape of the field in [RocketSim](https://github.com/ZealanL/RocketSim) (MIT). A
  place on its way counts when the ball is there, and at its height. Somebody has to bring
  it to the others: there it counts on the ground, at 15 m/s as in football.
- The jumps of a car are also those of RocketSim.
- How a car speeds up is simplified from
  [the notes of smish.dev](https://www.smish.dev/rocket_league/ground_control), and its
  top speed is in [the values of RLGym](https://rlgym.org/Cheatsheets/game_values).
- The place, the speed, the height and the boost of each car are those of the replay.

These parts are our own:

- the time that a car needs to turn, to go up to the ball, or to come back to the ground;
- how fast a car really gets somewhere, with boost then without: see the settings below;
- far from every player, the ground goes to the team that defends that side, since who
  would be there first says little;
- the single smooth line, which fits both best;
- the share of each team, which is the ground on its side of the line, and the one of a
  whole match, which is its average once a second while the ball is in play.

The way that a car faces does not count: on real replays, it did not help. When
boost and height are not in the data, as from a PC with an older version, the model goes by
what it has.

Since the map is flat, a place can go to a team which looks further from it: the other one
may be right below the ball, and not able to go that high.

### How good it is

The settings were chosen on 50 matches between professionals, then tried on 100 others of
the rest of the season, which had no part in them. This is how often the team that made the
next touch at a place was the one that the model gave it to, on these 100:

| Before the touch | Halfway line | Line | Color | Line in 1.18.0 | Color in 1.18.0 |
| --- | --- | --- | --- | --- | --- |
| 0.5 s (7,286 touches) | 57.7% | 79.5% | 87.3% | 79.0% | 85.2% |
| 1 s (6,134) | 57.7% | 74.8% | 80.5% | 74.3% | 76.3% |
| 2 s (2,949) | 57.4% | 64.0% | 65.2% | 63.3% | 62.9% |
| All (16,369) | 57.7% | 75.0% | 80.8% | 74.4% | 77.8% |

The version 1.18.0 had no boost, no height and no way of the ball. The color is better by
2.9 points (from 2.4 to 3.4 with 95% confidence). The line may not be (+0.6, from -0.1 to
1.1): it has no room for a small place that a team holds behind the other.

On 20 matches of ordinary players (2,118 touches), the color goes from 76.3% to 77.0% and
the line from 72.1% to 73.7%, which is too few touches to be sure of either.

Each part was also tried alone and with another, with its own settings from the same 50
matches. The time is the median for one map of 3 against 3 on the same computer, only to
compare them. All but the first and the last look at 80 by 55 cells:

| What counts | Color | Line | Time |
| --- | --- | --- | --- |
| Only who comes first, the lighter model of 1.18.0 | 74.0% | 74.0% | 1.0 ms |
| 1.18.0 | 77.8% | 74.4% | 7.0 ms |
| 1.18.0 with new settings | 78.6% | 76.1% | 5.4 ms |
| Boost | 79.0% | 76.8% | 5.9 ms |
| Way of the ball | 79.9% | 77.4% | 7.0 ms |
| Height | 79.4% | 73.8% | 7.5 ms |
| Boost, way of the ball | 80.2% | 77.5% | 7.8 ms |
| Boost, height | 79.9% | 74.5% | 9.0 ms |
| Way of the ball, height | 80.6% | 74.7% | 7.1 ms |
| All three | 81.1% | 75.3% | 8.0 ms |
| **All three, on 40 by 28 cells: the one of this plugin** | 80.8% | 75.0% | 2.0 ms |

Height helps the color and not the line: it makes small places around the way of the ball,
which one line cannot follow.

It says who holds the field now, and less about two seconds later.

### The settings

| Setting | Value |
| --- | --- |
| Uncertainty | 0.05 s |
| How fast a car that is there takes the ball | 4.3 per second, as in football |
| Push and top speed, with boost | 28 m/s², 23 m/s |
| The same without boost | 11 m/s², 20 m/s |
| Turning | 0.25 s per radian |
| Boost that lifts a car | 5.5 m/s² |

These are the ones that told the best who touches the ball next, not those of the engine of
the game: a player also dodges, and picks boost up on the way.

## Ball possession

The rule is the same live and in a replay. It follows the possession of
[subtr-actor](https://github.com/rlrml/subtr-actor) (MIT), written again here to work live:

- A team has the ball from its first touch, once it touches it again within 3 seconds.
- A single touch of the other team only challenges it. If the first team touches the ball
  again within 3 seconds, it had it all along. If the other team does, it has it from its
  own first touch.

Two parts are our own:

- After any other touch of a single team, that team has the ball for 1 second at most,
  until somebody else touches it. This lowers the neutral time.
- Touches of the same team within 0.12 seconds count as one: live, the game often tells
  a single touch several times.

The rest of the time is neutral, and the parts of the teams leave it out. On 41 matches of
3 against 3 it is about 27% of the time in play, and 42% on 12 matches of 2 against 2. See
`src/possession.ts`.

The touches of a replay are those that subtr-actor works out, since the replay does not
tell them all. Live, they are those that the game tells. They are close and not the same,
so the figure of a match can move a little once its replay is read. A match joined on the
way only counts from there.

## Our own rules

These are simple rules of this plugin, not models from elsewhere:

- **Where a save was going in**: the ball is followed with the gravity of the game and
  simple bounces. See `src/nets.ts`.
- **Boost and speed, live or before the figures of subtr-actor are ready**: from the gauge
  of each car, and how fast it goes at each moment.
- **Heat maps**: the time spent in each place.

## Automatic download

It follows what [rlapi](https://github.com/dank/rlapi) (MIT) and
[legendary](https://github.com/derrod/legendary) (GPL-3.0) found out about the services
of the game and of Epic.
