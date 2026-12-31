/** Tells a match from its replay. */

import {
  FIELD,
  GRID,
  METRE,
  PATH,
  type Analysis,
  type Happening,
  type Presence,
  type Result,
  type Side,
  type Spot,
  type TeamFigures,
  type Tick,
} from "./contract.ts";
import { control } from "./control.ts";
import type { Decoded } from "./decode.ts";
import { shares, tenth, together } from "./figures.ts";
import type { ReplayHeader } from "./header.ts";
import { plain } from "./moments.ts";
import { aim, fromFrame, netOf, ownNet, spot, within, type Place } from "./nets.ts";

/** In frames, of which there are thirty per second. */
export const SAME_ACTION = 15;
/** A shot takes some time to become a goal, or to be stopped. */
const SHOT_BEFORE = 150;
const HIGHLIGHT_BEFORE = 15;
const HIGHLIGHT_AFTER = 75;
/** The ball is taken this long before a save, at most, to know where it went. */
const SAVE_BEFORE = 45;

export function analyse(header: ReplayHeader, decoded: Decoded | null): Analysis {
  const framesPerSecond = (decoded && rateOf(decoded)) || header.framesPerSecond;
  const frames = header.frames || decoded?.frames || 0;
  const events = decoded && decoded.players.length > 0 ? told(header, decoded) : outlined(header);
  events.push(
    ...header.highlights
      .filter((frame) => !events.some((event) => isAt(event.frame, frame)))
      .map((frame) => ({ ...NOTHING, kind: "highlight" as const, frame })),
  );
  events.sort((a, b) => a.frame - b.frame);
  const at = (frame: number) => Math.round((frame / framesPerSecond) * 100) / 100;
  const happened = events.map(({ frame, ...event }, id) => ({ id, ...event, seconds: at(frame) }));
  const clock = (decoded?.clock ?? []).map(([frame, ...shown]): Tick => [at(frame), ...shown]);
  return {
    title: header.title,
    map: header.map,
    score: header.score,
    seconds: frames ? frames / framesPerSecond : null,
    framesPerSecond,
    // Without a time limit, it may stand still.
    ...(clock.length > 1 && { clock }),
    events: happened,
    moments: plain(happened),
    players: header.players.map(({ account: _, ...player }): Result => {
      const drive = decoded?.players.find(({ name }) => name === player.name);
      const known = drive && drive.seconds > 0;
      return {
        ...player,
        boost: known ? tenth(drive.boost) : null,
        speed: known ? tenth(drive.speeds / drive.seconds) : null,
      };
    }),
    ...(decoded && { sides: [side(decoded.teams[0]), side(decoded.teams[1])] }),
    teams: decoded && teams(decoded),
    control: decoded && control(decoded, framesPerSecond),
    touches: [],
    presence: decoded && isUsualField(header.map) ? presence(decoded, framesPerSecond) : [],
    complete: decoded !== null,
  };
}

/** The game often records fewer frames than the header says, such as 22 a second rather than 30. */
function rateOf({ play, playSeconds }: Decoded): number {
  const frames = play.reduce((sum, [from, to]) => sum + to - from, 0);
  return playSeconds > 0 ? Math.round((frames / playSeconds) * 100) / 100 : 0;
}

const side = (name: string | null): Side => ({ name, color: null });

function teams({ players, ...decoded }: Decoded): [TeamFigures, TeamFigures] {
  const possession = shares(decoded.possession);
  const territory = shares(decoded.territory);
  const team = (number: 0 | 1): TeamFigures => ({
    ...together(players.filter((player) => player.team === number)),
    possession: possession?.[number] ?? null,
    territory: territory?.[number] ?? null,
  });
  return [team(0), team(1)];
}

/** The maps for Hoops, Dropshot and the like have another shape. */
export function isUsualField(map: string | null): boolean {
  return !/hoops|dunk|shattershot|core ?707|throwback/i.test(map ?? "");
}

type Told = Omit<Happening, "id" | "seconds"> & { frame: number };
const NOTHING = { player: null, team: null, other: null, epic: false, spot: null };

/** A highlight goes with what made the game keep it. */
function isAt(event: number, highlight: number): boolean {
  return event >= highlight - HIGHLIGHT_BEFORE && event <= highlight + HIGHLIGHT_AFTER;
}

/** From the start of the file alone. */
function outlined(header: ReplayHeader): Told[] {
  return header.goals.map(({ frame, player, team }) => ({
    ...NOTHING,
    kind: "goal",
    frame,
    player: player || null,
    team,
  }));
}

function told(header: ReplayHeader, decoded: Decoded): Told[] {
  const ball = new Ball(decoded);
  const who = (index: number | null | undefined) => {
    const player = index == null ? undefined : decoded.players[index];
    return { player: player?.name ?? null, team: player?.team ?? null };
  };
  const all = decoded.events.map((event) => ({ ...event, ...who(event.player), by: event.player }));
  const of = (kind: string) => all.filter((event) => event.kind === kind);
  const shots = new Set(of("shot"));
  /** Takes the shot that led to something, which is then not told twice. */
  const shotBefore = (frame: number, isRight: (shot: (typeof all)[number]) => boolean) => {
    const shot = [...shots].findLast(
      (shot) =>
        shot.frame <= frame + SAME_ACTION && shot.frame >= frame - SHOT_BEFORE && isRight(shot),
    );
    if (shot) shots.delete(shot);
    return shot ?? null;
  };

  const goals: Told[] = header.goals.map(({ frame, player, team }) => {
    shotBefore(frame, (shot) => shot.player === player);
    const assist = of("assist").find(
      (assist) => Math.abs(assist.frame - frame) <= SAME_ACTION && assist.team === team,
    );
    return {
      ...NOTHING,
      kind: "goal",
      frame,
      player: player || null,
      team,
      other: assist?.player ?? null,
      spot: ball.entry(frame),
    };
  });
  const epic = of("epicSave");
  const saves = of("save").map(({ frame, player, team, by }): Told => {
    const shot = shotBefore(frame, (shot) => shot.team !== team);
    return {
      kind: "save",
      frame,
      player,
      team,
      other: shot?.player ?? null,
      epic: epic.some((other) => other.by === by && Math.abs(other.frame - frame) <= SAME_ACTION),
      spot: ball.stopped(frame, ownNet(team), decoded.cars[by ?? -1]),
    };
  });
  const crossbars = of("crossbar").map(({ frame, player, team }): Told => {
    return { ...NOTHING, kind: "crossbar", frame, player, team, spot: ball.onFrame(frame) };
  });
  const demolitions = of("demolition").map(({ frame, player, team, other }): Told => {
    return { ...NOTHING, kind: "demolition", frame, player, team, other: who(other).player };
  });
  const missed = [...shots].map(({ frame, player, team }): Told => {
    const place = ball.at(frame);
    const speed = ball.speed(frame);
    const net = team === 0 ? 1 : 0;
    return {
      ...NOTHING,
      kind: "shot",
      frame,
      player,
      team,
      spot: place && speed ? aim(place, speed, net) : null,
    };
  });
  return [...goals, ...saves, ...crossbars, ...demolitions, ...missed];
}

class Ball {
  readonly #track: Float32Array;

  constructor({ ball }: Decoded) {
    this.#track = ball;
  }

  at(frame: number): Place | null {
    return this.#read(frame * 6);
  }

  speed(frame: number): Place | null {
    return this.#read(frame * 6 + 3);
  }

  /** Where the ball went into the net. */
  entry(goal: number): Spot | null {
    // It explodes behind the line, a little before or after the goal is counted.
    for (let frame = goal + SAME_ACTION; frame > goal - 2 * SAME_ACTION; frame--) {
      const after = this.at(frame);
      const before = this.at(frame - 1);
      if (!after || !before) continue;
      if (Math.abs(after.y) < FIELD.goalLine || Math.abs(before.y) > FIELD.goalLine) continue;
      const part = (FIELD.goalLine - Math.abs(before.y)) / (Math.abs(after.y) - Math.abs(before.y));
      return spot(netOf(after.y), {
        x: before.x + (after.x - before.x) * part,
        z: before.z + (after.z - before.z) * part,
      });
    }
    const place = this.at(goal) ?? this.at(goal - 1);
    return place && Math.abs(place.y) > FIELD.goalLine - 300 ? spot(netOf(place.y), place) : null;
  }

  /**
   * Where the ball would have gone in without the save. The game counts a save at
   * the touch or a little later, so this looks for the last moment when the ball
   * was on its way to the net.
   */
  stopped(save: number, net: 0 | 1 | null, keeper: Float32Array | undefined): Spot | null {
    if (net === null) return null;
    let nearest = { distance: Infinity, place: null as Place | null };
    for (let frame = save + 2; frame > save - SAVE_BEFORE; frame--) {
      const place = this.at(frame);
      const speed = this.speed(frame);
      if (!place || !speed) continue;
      const expected = aim(place, speed, net);
      if (expected) return expected;
      const distance = keeper ? far(place, keeper, frame) : Infinity;
      if (distance < nearest.distance) nearest = { distance, place };
    }
    // It was not on target by this reckoning: only the touch is known.
    return nearest.place && spot(net, nearest.place);
  }

  /** Where the ball hit a post or the crossbar. */
  onFrame(hit: number): Spot | null {
    let best: Place | null = null;
    for (let frame = hit - SAME_ACTION; frame <= hit + SAME_ACTION; frame++) {
      const place = this.at(frame);
      if (place && (!best || fromFrame(place) < fromFrame(best))) best = place;
    }
    return best && spot(netOf(best.y), best);
  }

  #read(at: number): Place | null {
    const [x = NaN, y = NaN, z = NaN] = this.#track.subarray(at, at + 3);
    return Number.isNaN(x) ? null : { x, y, z };
  }
}

function far(from: Place, track: Float32Array, frame: number): number {
  const [x = NaN, y = NaN, z = NaN] = track.subarray(frame * 3, frame * 3 + 3);
  const distance = Math.hypot(from.x - x, from.y - y, from.z - z);
  return Number.isNaN(distance) ? Infinity : distance;
}

/** The ball, both teams, then each player. */
function presence({ ball, cars, speeds, boosts, players, frames }: Decoded, framesPerSecond: number): Presence[] {
  const count = (tracks: { track: Float32Array; size: number }[]) => {
    const cells = new Array<number>(GRID.columns * GRID.rows).fill(0);
    for (const { track, size } of tracks) {
      for (let frame = 0; frame < frames; frame++) {
        const x = track[frame * size] ?? NaN;
        const y = track[frame * size + 1] ?? NaN;
        if (Number.isNaN(x) || Number.isNaN(y)) continue;
        const cell = cellOf(x, y);
        cells[cell] = (cells[cell] ?? 0) + 1;
      }
    }
    return scaled(cells);
  };
  /** Three numbers of a track, at each step of a path. The first of them is at `from`. */
  const steps = (track: Float32Array, size: number, from = 0) =>
    Array.from({ length: Math.floor((frames / framesPerSecond) * PATH.perSecond) }, (_, step) => {
      const at = Math.round((step / PATH.perSecond) * framesPerSecond) * size + from;
      const [x = NaN, y = NaN, z = NaN] = track.subarray(at, at + 3);
      return [x, y, z] as const;
    });
  /** Whole, and zero when it is not on the field. */
  const whole = (value: number, unit: number) => Math.round(value / unit) || 0;
  /** Where it is and how fast it goes. The field lies on its side. */
  const moves = (track: Float32Array, size: number, speeds = track, from = 0) => {
    const places = steps(track, size);
    const ways = steps(speeds, size, from);
    return {
      path: places.map(([x, y]) => (Number.isNaN(x) || Number.isNaN(y) ? -1 : cellOf(x, y, PATH))),
      speeds: ways.flatMap(([x, y]) => [whole(y, METRE), whole(-x, METRE)]),
      heights: places.map(([, , z]) => whole(z, METRE / 10)),
      climbs: ways.map(([, , z]) => whole(z, METRE)),
    };
  };
  const tank = (track: Float32Array) =>
    steps(track, 1).map(([left]) => (Number.isNaN(left) ? -1 : Math.round(left)));
  const car = (track: Float32Array) => ({ track, size: 3 });
  return [
    { player: "", team: null, cells: count([{ track: ball, size: 6 }]), ...moves(ball, 6, ball, 3) },
    ...[0, 1].map((team) => ({
      player: "",
      team,
      cells: count(cars.filter((_, index) => players[index]?.team === team).map(car)),
    })),
    // Those who only watch are in the file too.
    ...cars.flatMap((track, index) => {
      const { name = "", team = null } = players[index] ?? {};
      if (team === null) return [];
      const boost = tank(boosts[index] ?? new Float32Array());
      return [{ player: name, team, cells: count([car(track)]), ...moves(track, 3, speeds[index] ?? new Float32Array()), boosts: boost }];
    }),
  ];
}

/** The field lies on its side: the net of the blue team is on the left. */
export function cellOf(x: number, y: number, { columns, rows } = GRID): number {
  const column = Math.floor((y / FIELD.length + 0.5) * columns);
  const row = Math.floor((0.5 - x / FIELD.width) * rows);
  return within(row, 0, rows - 1) * columns + within(column, 0, columns - 1);
}

/** A few cells hold most of the time, such as those of the kick-off. */
function scaled(cells: number[]): number[] {
  const sorted = cells.filter((cell) => cell > 0).sort((a, b) => a - b);
  const most = sorted[Math.floor(sorted.length * 0.98)] ?? 1;
  return cells.map((cell) => Math.round(Math.min(cell / most, 1) ** 0.65 * 99));
}
