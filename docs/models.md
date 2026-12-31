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

The full model is the **pitch control** of William Spearman, from football ("Beyond
Expected Goals", 2018). It tells how likely each team is to get a ball that goes to a
place, from when each player can be there and when the ball is.

- The formula and its values (0.45 s of uncertainty, 4.3 for how fast a player takes the
  ball) follow the open code of Laurie Shaw,
  [LaurieOnTracking](https://github.com/Friends-of-Tracking-Data-FoTD/LaurieOnTracking),
  under the MIT licence. It was written again for this plugin, and keeps the same speed
  for the ball, 15 m/s. The reaction time of football, 0.7 s, is left out.
- The lighter model only looks at who can be there first, an idea also from football. See
  [A New Metric for Pitch Control based on an Intuitive Motion Model](https://www.sfu.ca/~tswartz/papers/pitch_control.pdf),
  by Lucas Wu and Tim B. Swartz.
- How a car speeds up is simplified from
  [the notes of smish.dev](https://www.smish.dev/rocket_league/ground_control), and its
  top speed is in [the values of RLGym](https://rlgym.org/Cheatsheets/game_values).
- The place and the speed of each car are those of the replay.

These parts are our own:

- the time that a car needs to turn;
- far from every player, the ground goes to the team that defends that side, since who
  would be there first says little;
- the single smooth line, which fits both best;
- the share of each team, which is the ground on its side of the line.

Boost, height and the way that a car faces do not count.

### How good it is

The settings were chosen on 11 real matches, then tried on 10 others. This is how often
the team on whose side of the line a place was made the next touch there:

| Before the touch | Halfway line | Lighter model | Full model |
| --- | --- | --- | --- |
| 0.5 s (981 touches) | 54.7% | 79.5% | 81.5% |
| 1 s (873) | 53.8% | 74.8% | 76.7% |
| 2 s (570) | 50.9% | 56.5% | 56.7% |

It says who holds the field now, and little about two seconds later.

## Our own rules

These are simple rules of this plugin, not models from elsewhere:

- **Ball control**: the team with a player within about 10 metres, clearly closer than the
  other team. See `src/control.ts`.
- **Estimated possession**: the last team that touched the ball.
- **Where a save was going in**: the ball is followed with the gravity of the game and
  simple bounces. See `src/nets.ts`.
- **Boost and speed, live or before the figures of subtr-actor are ready**: from the gauge
  of each car, and how fast it goes at each moment.
- **Heat maps**: the time spent in each place.

## Automatic download

It follows what [rlapi](https://github.com/dank/rlapi) (MIT) and
[legendary](https://github.com/derrod/legendary) (GPL-3.0) found out about the services
of the game and of Epic.
