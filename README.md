# Replays

A plugin for [BakingCore](https://github.com/Quillianne/BakingCore) that finds the
replay of each match of Rocket League, and shows how it was played.

![The summary of an invented match: its timeline, the teams compared and the key moments](docs/summary.png)

- **Analysis page**, for a replay, or live with less detail. The timeline stays at the
  top, with four parts below:
  - **Summary**: the teams compared, with the part of the field that each one held, and the key moments with the score.
  - **Players**: score, boost, moves and place of each one, in tables that sort. A
    click on a player opens their own page, beside the average of the match.
  - **Moments**: goals and how they came, saves, shots, crossbars, demolitions,
    kick-offs, duels and passes, by kind and by player. Each at the time that the
    clock of the match showed, such as 4:06, or +0:32 in overtime.
  - **Field**: who holds the field at the cursor, or where a player, a team or the ball
    was, with the place of everyone at the cursor. A click on one of them shows where they
    were. Beside it, both goals from the front with where each ball went in, or was going
    in when someone stopped it. The replay plays there by itself too, without the game.

![Which team holds the field, with the place of every player](docs/field.png)

- **Progression**: your figures in your last 20 matches of a mode, with their average,
  how they change, and the last 5 beside those before. From the replays that you have.
- **Camera**: a replay starts on you when you are in it, even if you open it from the
  menus of the game. A setting also goes to the player of each moment.
- **Your accounts**: "That's me", on the page of a player, adds the account of a console
  to yours in BakingCore. Its matches then count in Progression. This needs BakingCore
  0.2.0-beta.7 or later.
- **For other plugins**: which replay goes with a match, what happens in it, and the
  matches that you played, from a console too. The Session plugin adds them to your history.
- **From another PC**: the replays stay on the PC of the game. With this plugin on
  both, and once its user accepts, the page works from anywhere.

The game only keeps the replays that the player saves. An option gets the others: see
[Automatic download](#automatic-download).

## What to know

| | Live | Replay |
| --- | --- | --- |
| Map | Where the ball was touched | Where the ball, each team and each player were: all along, up to the cursor, or during the last 30 seconds. Or which team holds the field at the cursor |
| Field possession | No | An estimate. Around the players, each place shows how likely each team is to get a ball played there, by the place, the speed, the height and the boost of its cars, and by where the ball goes by itself (the pitch control of William Spearman, from football: see [Models and sources](docs/models.md)). Far from them, it goes to the team that defends that side. Where the ball passes, it counts at its height there, and on the ground elsewhere. A demolished player does not count until they come back. The higher the players and the ball are, the larger their dots. A button shows where the ball goes in two seconds if nobody touches it, and how fast each player goes. |
| Names and colors of the teams | Those that the game gives | The names when they are not the usual ones, always in blue and orange |
| Goals | Where the ball went in, sometimes only once the replay of the goal ends, since the game first sends the place of the goal before | Where the ball went in |
| Saves | Where the ball was touched | Where the ball was going in, worked out from its speed |
| Boost and speed | Hidden by the game for the other team while you play | Of everyone |
| Who has the ball | The team that touches it twice in a row within 3 seconds, from the first of these touches. A single touch gives it for 1 second at most, and the rest is neutral. The last seconds may still change | The same rule, once the figures of the players are there |
| Players | Score, goals, assists, saves and shots | Boost, moves, place, duels and passes too |
| Expected goals | No | In 2 against 2 only, as an estimate |
| Move in time | The game does not allow it | A click also moves the game. Without it, the page plays the replay by itself |

[Models and sources](docs/models.md) tells where each figure comes from, the projects that
this plugin relies on, and how good the model of the field is on real matches.

The figures of the players take a second or two the first time a replay opens. They are
then kept, for the last 1000 replays.

An update of the game can prevent the full reading of its new replays for a while.
Goals, score and statistics are at the start of the file, and still show.

## Automatic download

Off unless you turn it on in the settings of BakingCore, under “Analysis”. A minute after you close the
game, it gets the replays of your last matches, which the servers of the game keep for a
short time: 20 matches at most. It does nothing while the game runs, since both cannot
be connected at once.

**This is not an official access.** It asks the servers as the game does, which the
terms of Epic and Psyonix do not provide for. Nobody can promise that it is without risk
for your account, and an update of the game may stop it for a while.

There are two ways to link an Epic account, and none sees your password:

| | Limited, the default | Lasting |
| --- | --- | --- |
| Signs in as | The game | The Epic launcher |
| Reaches | The game | All that the launcher does, far beyond the game |
| Ends | After 8 hours without BakingCore | After a year without use |

BakingCore keeps the access locked with a key of the system. This does not stop a
program that already runs as you. "Forget this account" ends it at Epic too.

The replays go to a folder of the plugin, with a limit of size that you choose, and do not
show in the menus of the game. "Keep in the game" moves one to the folder of the game. A
setting puts all the next ones there: its list then grows with each match, since nothing
is ever removed nor replaced in that folder.

A match whose replay is already there is not downloaded. If you save it in the game after
that, the copy of the plugin goes away.

This needs a version of BakingCore that keeps secrets, later than 0.2.0-beta.4.

## Upload to Ballchasing

Off unless you turn it on, and apart from the download: each works without the other. It
sends each new replay of this PC to [ballchasing.com](https://ballchasing.com), never
during a match, with the key that the site gives you. BakingCore keeps this key locked.

You choose who sees them there: only you at first, those who have the link, or everyone.
A replay holds the names of all its players. The replays from before are not sent, but a
button on the page sends the one that you look at.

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

`played` lists the matches of the user in the replays of this PC, and `playedMatch` tells
one of them: mode, players and goals. The data `playedRevision` changes when there may be
a new one. What to do with them, such as leaving out those that are already known, is for
your plugin to decide. Read the matches one at a time, and not while the user plays.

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
| `src/possession.ts` | Who has the ball, live and in a replay |
| `src/figures.ts` | Boost, speed and possession, live |
| `src/camera.ts` | Whom the camera of a replay goes to |
| `src/matching.ts` | Finds the replay of a match |
| `src/played.ts` | The matches of the user, for a plugin that keeps a history |
| `src/progress.ts` | The figures of the user, match after match |
| `src/desk.ts` | What the page shows |
| `src/download` | The automatic download, apart from the rest |
| `src/upload` | The upload, apart from the rest too |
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

`node tools/try-download.ts` tries the lasting link and the download with a real
account, without the app, and ends the access after. Use an account that you can afford
to lose.

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE). The decoder contains boxcars and subtr-actor,
under the MIT licence, the download follows the work of [rlapi](https://github.com/dank/rlapi), and the page has the Barlow and Anton fonts, under the SIL Open Font License: see
[`web/licenses`](web/licenses).
