# Replays

A plugin for [BakingCore](https://github.com/Quillianne/BakingCore) that finds the
replay of each match of Rocket League, and shows how it was played.

- **Analysis page**, for a replay, or live with less detail. The timeline stays at the
  top, with four parts below:
  - **Summary**: the teams compared, and the key moments with the score.
  - **Players**: score, boost, moves and place of each one, in tables that sort. A
    click on a player opens their own page, beside the average of the match.
  - **Moments**: goals and how they came, saves, shots, crossbars, demolitions,
    kick-offs, duels and passes, by kind and by player.
  - **Field**: a map, and both goals from the front with where each ball went in, or
    was going in when someone stopped it.
- **Camera**: a replay starts on you when you are in it, even if you open it from the
  menus of the game. A setting also goes to the player of each moment.
- **For other plugins**: which replay goes with a match, and what happens in it.
- **From another PC**: the replays stay on the PC of the game. With this plugin on
  both, and once its user accepts, the page works from anywhere.

The game only keeps the replays that the player saves.

## What to know

| | Live | Replay |
| --- | --- | --- |
| Map | Where the ball was touched | Where the ball, each team and each player were, or which team was there more: all along, up to the cursor, or during the last 30 seconds |
| Saves | Where the ball was touched | Where the ball was going in, worked out from its speed |
| Boost and speed | Hidden by the game for the other team while you play | Of everyone |
| Who has the ball | Estimated possession: the last team that touched it | Ball control: the team with a player within about 10 metres, clearly closer than the other team, or neutral when it is contested or free |
| Players | Score, goals, assists, saves and shots | Boost, moves, place, duels and passes too |
| Expected goals | No | In 2 against 2 only, as an estimate |
| Move in time | The game does not allow it | A click also moves the game |

The figures of the players take a second or two the first time a replay opens. They are
then kept, for the last 1000 replays.

An update of the game can prevent the full reading of its new replays for a while.
Goals, score and statistics are at the start of the file, and still show.

## Use it from a plugin

Add `"uses": { "baking.replays": "1.2" }` to `baking.json`. All of it is in
[`contracts/replays.json`](contracts/replays.json).

```js
const { value, problem } = await baking.call("baking.replays@1/read", { source, name });
```

`source` is the PC of the game. `problem` says why its replays cannot be read, such as
`refused`: call `propose` then, and try again from time to time. Your plugin has
nothing else to do for other PCs.

The data `baking.replays@1/figures` compares the teams during the match of the game.
What is not known is `null`. `events` of a replay has everything that happened, and `moments` puts together what
happened in the same attack. To move in a replay, call `go` with the `player` and the
`team` of the moment: the camera follows the settings of the user.

To put a bar at the top of the Analysis page, add an entry to
`baking.replays@1/toolbars`, with a module like this one:

```js
export default function ({ host, baking, language }) {
  const button = document.createElement("button");
  button.textContent = "Pause";
  button.onclick = () => baking.call("baking.cast@2/setPaused", { paused: true });
  host.append(button);
}
```

With several bars, the page shows one at a time and the user chooses.

## How it works

| | |
| --- | --- |
| `decoder` | Reads the whole file, with [boxcars](https://github.com/nickbabcock/boxcars). In Rust, built to WebAssembly |
| `decoder/src/measure.rs` | What each player did, with [subtr-actor](https://github.com/rlrml/subtr-actor) |
| `src/measure.ts`, `src/measurer.ts` | Does it aside, once for each replay, and keeps it |
| `src/header.ts` | Reads its start only: names, score, goals |
| `src/folders.ts` | Finds the files, by name only |
| `src/analysis.ts` | Tells the match from what the decoder found |
| `src/live.ts` | Tells it from the events of the game |
| `src/figures.ts` | Boost, speed and possession, live |
| `src/camera.ts` | Whom the camera of a replay goes to |
| `src/matching.ts` | Finds the replay of a match |
| `src/desk.ts` | What the page shows |
| `src/panel`, `web` | The page |

A match is known by the identifier of the game when the file has it. Otherwise the
players, the score and the time have to be the same. When two replays suit, the user
is asked once.

## Work on it

You need Node.js 22.18 or later, Rust, and the `baking` tool of BakingCore.

```sh
npm ci
npm run build
baking dev . --scenario spectator
npm run check
BAKING=/path/to/baking npm test
```

Without `BAKING`, the test with the app is skipped. To try the decoder on a file of
yours, `REPLAY=/path/to/file.replay npm test`: no replay is kept here, since they hold
the names of players.

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE). The decoder contains boxcars and subtr-actor,
under the MIT licence, and the page the Barlow font, under the SIL Open Font License: see
[`web/licenses`](web/licenses).
