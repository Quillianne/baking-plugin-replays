//! Reads what happens in a whole `.replay` file, with
//! [boxcars](https://docs.rs/boxcars), so that the plugin only has to look at
//! positions and names.

mod measure;

use std::collections::{HashMap, HashSet};

use boxcars::{Attribute, ParserBuilder};
use serde_json::{Value, json};

pub use measure::measure;

/// Counters of a player, which the game repeats now and then.
const COUNTERS: [(&str, &str); 6] = [
    ("MatchGoals", "goal"),
    ("MatchAssists", "assist"),
    ("MatchSaves", "save"),
    ("MatchEpicSaves", "epicSave"),
    ("MatchShots", "shot"),
    ("MatchCrossbarHits", "crossbar"),
];
/// Totals of a player, which are only given and tell no event.
const TOTALS: [&str; 2] = ["MatchDemolishes", "BallTouches"];
/// The gauge of the game goes from 0 to 255, and lasts three seconds.
const FULL_TANK: f32 = 255.0;
const BURN: f32 = FULL_TANK / 3.0;
/// Between two values of the file, the gauge is only known this well. A larger
/// difference is a pad or a new car.
const DRIFT: f32 = 8.0;
/// From the unit of the game, per second, to km/h.
const KMH: f32 = 0.036;
/// The same demolition is announced several times.
const SAME_DEMOLITION: usize = 90;

const NOWHERE: [f32; 3] = [f32::NAN; 3];

pub struct Decoded {
    /// The players and what they did, by frame.
    pub story: Value,
    /// For each frame, the place of the ball then its speed.
    pub ball: Vec<[f32; 6]>,
    /// For each player, their place at each frame.
    pub cars: Vec<Vec<[f32; 3]>>,
    /// For each player then each frame, the speed of their car.
    pub speeds: Vec<Vec<[f32; 3]>>,
    /// For each player then each frame, what is left in their tank. Not a number when
    /// nothing told it.
    pub boosts: Vec<Vec<f32>>,
}

/// The part of a car that boosts.
#[derive(Default)]
struct Tank {
    car: Option<i32>,
    left: f32,
    /// The game told what is left. The other parts of a car never do.
    told: bool,
    /// Odd while it works.
    active: u8,
}

/// What a player did while the ball was in play.
#[derive(Default, Clone, Copy)]
struct Drive {
    boost: f32,
    /// Seconds with a car, and the sum of its speeds over them.
    seconds: f32,
    speeds: f32,
}

#[derive(Default)]
struct Players {
    /// Name and team.
    known: Vec<(String, Option<i32>)>,
    /// From the actor that stands for a player.
    by_actor: HashMap<i32, usize>,
}

impl Players {
    fn enter(&mut self, actor: i32, name: &str) {
        // Someone who comes back is given another actor.
        let index = self
            .known
            .iter()
            .position(|(known, _)| known == name)
            .unwrap_or_else(|| {
                self.known.push((name.to_owned(), None));
                self.known.len() - 1
            });
        self.by_actor.insert(actor, index);
    }
}

pub fn decode(file: &[u8]) -> Result<Decoded, String> {
    let replay = ParserBuilder::new(file)
        .must_parse_network_data()
        .parse()
        .map_err(|error| error.to_string())?;
    let network = replay.network_frames.ok_or("there are no frames")?;
    let object = |name: &str| {
        let found = replay.objects.iter().position(|object| object == name);
        found.map_or(-1, |index| index as i32)
    };
    let starting = |prefix: &str| -> HashMap<i32, &str> {
        let all = replay.objects.iter().enumerate();
        all.filter_map(|(index, name)| Some((index as i32, name.strip_prefix(prefix)?)))
            .collect()
    };
    let counters: HashMap<i32, &str> = starting("TAGame.PRI_TA:")
        .into_iter()
        .filter_map(|(id, name)| {
            let (_, kind) = COUNTERS.iter().find(|(counter, _)| *counter == name)?;
            Some((id, *kind))
        })
        .collect();
    // Older versions of the game do not write all of them.
    let totals = TOTALS.map(|name| object(&format!("TAGame.PRI_TA:{name}")));
    let playlist_of_match = object("ProjectX.GRI_X:ReplicatedGamePlaylist");
    let balls = starting("Archetypes.Ball.");
    let teams = starting("Archetypes.Teams.Team");
    // Only written for the teams that do not have the usual name.
    let team_name = object("TAGame.Team_TA:CustomTeamName");
    let player_name = object("Engine.PlayerReplicationInfo:PlayerName");
    let player_team = object("Engine.PlayerReplicationInfo:Team");
    let car_player = object("Engine.Pawn:PlayerReplicationInfo");
    let car_of_part = object("TAGame.CarComponent_TA:Vehicle");
    let part_active = object("TAGame.CarComponent_TA:ReplicatedActive");
    // Older files have the first one, newer files the second.
    let old_boost = object("TAGame.CarComponent_Boost_TA:ReplicatedBoostAmount");
    let new_boost = object("TAGame.CarComponent_Boost_TA:ReplicatedBoost");
    let hit_team = object("TAGame.Ball_TA:HitTeamNum");
    let was_hit = object("TAGame.GameEvent_Soccar_TA:bBallHasBeenHit");
    let phase = object("TAGame.GameEvent_TA:ReplicatedStateName");
    let clock_left = object("TAGame.GameEvent_Soccar_TA:SecondsRemaining");
    let clock_over = object("TAGame.GameEvent_Soccar_TA:bOverTime");
    let body = object("TAGame.RBActor_TA:ReplicatedRBState");
    // Files from before 2018 count in another unit.
    let unit = if replay.net_version.unwrap_or(0) < 5 {
        100.0
    } else {
        1.0
    };

    let mut players = Players::default();
    let mut team_actors: HashMap<i32, i32> = HashMap::new();
    let mut team_names: [Option<String>; 2] = [None, None];
    let mut team_of: HashMap<i32, i32> = HashMap::new();
    let mut cars: HashMap<i32, i32> = HashMap::new();
    let mut places: HashMap<i32, [f32; 3]> = HashMap::new();
    let mut ball: Option<i32> = None;
    let mut ball_state = [f32::NAN; 6];
    let mut counted: HashMap<(usize, &str), i32> = HashMap::new();
    let mut summed: HashMap<(usize, usize), i32> = HashMap::new();
    let mut playlist: Option<i32> = None;
    let mut demolitions: HashMap<(i32, i32), usize> = HashMap::new();
    let mut tanks: HashMap<i32, Tank> = HashMap::new();
    let mut speeds: HashMap<i32, [f32; 3]> = HashMap::new();
    let mut drives: Vec<Drive> = Vec::new();
    // Neither during a countdown, nor between a goal and the next kick-off.
    let mut in_play = false;
    let mut hit = false;
    let mut last_team: Option<usize> = None;
    let mut play_seconds = 0.0;
    let mut play: Vec<[usize; 2]> = Vec::new();
    let mut possession = [0.0_f32; 2];
    let mut territory = [0.0_f32; 2];
    // What the clock of the match shows, each time that it changes.
    let mut clock: Option<i32> = None;
    let mut overtime = false;
    let mut ticks: Vec<(usize, i32, bool)> = Vec::new();
    let mut events = Vec::new();
    let mut ball_track = Vec::with_capacity(network.frames.len());
    let mut car_tracks: Vec<Vec<[f32; 3]>> = Vec::new();
    let mut speed_tracks: Vec<Vec<[f32; 3]>> = Vec::new();
    let mut boost_tracks: Vec<Vec<f32>> = Vec::new();

    // Demolished cars. The game leaves them where they were, and gives a new one.
    let mut wrecks = HashSet::new();

    for (at, frame) in network.frames.iter().enumerate() {
        for actor in &frame.deleted_actors {
            wrecks.remove(&actor.0);
            places.remove(&actor.0);
            speeds.remove(&actor.0);
            tanks.remove(&actor.0);
            if ball == Some(actor.0) {
                ball = None;
                ball_state = [f32::NAN; 6];
            }
        }
        for actor in &frame.new_actors {
            let (id, object) = (actor.actor_id.0, actor.object_id.0);
            wrecks.remove(&id);
            places.remove(&id);
            speeds.remove(&id);
            tanks.remove(&id);
            cars.remove(&id);
            if balls.contains_key(&object) {
                ball = Some(id);
                ball_state = [f32::NAN; 6];
            }
            if let Some(number) = teams.get(&object).and_then(|text| text.parse().ok()) {
                team_actors.insert(id, number);
            }
        }
        // Who is who comes first, since the rest of the frame relies on it. The link
        // of a car is kept once cut, which happens just before its demolition.
        for update in &frame.updated_actors {
            let (id, object) = (update.actor_id.0, update.object_id.0);
            match &update.attribute {
                Attribute::String(name) if object == player_name => players.enter(id, name),
                Attribute::String(name) if object == team_name => {
                    let number = team_actors.get(&id).and_then(|team| usize::try_from(*team).ok());
                    if let Some(kept) = number.and_then(|number| team_names.get_mut(number)) {
                        *kept = Some(name.trim().to_owned()).filter(|name| !name.is_empty());
                    }
                }
                Attribute::ActiveActor(player) if object == car_player && player.active => {
                    cars.insert(id, player.actor.0);
                }
                Attribute::ActiveActor(team) if object == player_team && team.active => {
                    team_of.insert(id, team.actor.0);
                }
                _ => {}
            }
        }
        // Both can change in the same frame, in either order.
        for update in &frame.updated_actors {
            match &update.attribute {
                Attribute::Int(left) if update.object_id.0 == clock_left => {
                    clock = Some(*left);
                }
                Attribute::Boolean(over) if update.object_id.0 == clock_over => overtime = *over,
                _ => {}
            }
        }
        if let Some(left) = clock
            && ticks
                .last()
                .is_none_or(|last| (last.1, last.2) != (left, overtime))
        {
            ticks.push((at, left, overtime));
        }
        for (actor, team) in &team_of {
            if let (Some(&index), Some(&number)) =
                (players.by_actor.get(actor), team_actors.get(team))
            {
                players.known[index].1 = Some(number);
            }
        }

        let driver = |car: i32| players.by_actor.get(cars.get(&car)?).copied();
        drives.resize(players.known.len(), Drive::default());
        let mut burn = |tank: &Tank, amount: f32| {
            if let Some(player) = tank.car.and_then(driver) {
                drives[player].boost += amount;
            }
        };
        for tank in tanks
            .values_mut()
            .filter(|tank| in_play && tank.active % 2 == 1)
        {
            let used = tank.left.min(BURN * frame.delta);
            tank.left -= used;
            burn(tank, used);
        }
        for update in &frame.updated_actors {
            let (id, object) = (update.actor_id.0, update.object_id.0);
            let left = match &update.attribute {
                Attribute::Byte(left) if object == old_boost => *left,
                Attribute::ReplicatedBoost(boost) if object == new_boost => boost.boost_amount,
                Attribute::Byte(active) if object == part_active => {
                    tanks.entry(id).or_default().active = *active;
                    continue;
                }
                Attribute::ActiveActor(car) if object == car_of_part && car.active => {
                    tanks.entry(id).or_default().car = Some(car.actor.0);
                    continue;
                }
                Attribute::Byte(team) if object == hit_team => {
                    last_team = Some(usize::from(*team)).filter(|team| *team < 2);
                    continue;
                }
                Attribute::Boolean(value) if object == was_hit => {
                    hit = *value;
                    continue;
                }
                Attribute::Int(name) if object == phase => {
                    let name = replay.names.get(*name as usize);
                    let now = name.is_some_and(|name| name == "Active");
                    // The team that scored keeps nothing.
                    hit &= now;
                    in_play = now;
                    continue;
                }
                _ => continue,
            };
            let tank = tanks.entry(id).or_default();
            let left = f32::from(left);
            let missed = tank.left - left;
            if in_play && missed.abs() <= DRIFT {
                burn(tank, missed);
            }
            tank.left = left;
            tank.told = true;
        }
        for update in &frame.updated_actors {
            let (id, object) = (update.actor_id.0, update.object_id.0);
            let demolition = match &update.attribute {
                Attribute::Int(value) if object == playlist_of_match => {
                    playlist = Some(*value);
                    None
                }
                Attribute::Int(value) => {
                    if let (Some(total), Some(&player)) = (
                        totals.iter().position(|total| *total == object),
                        players.by_actor.get(&id),
                    ) {
                        let most = summed.entry((player, total)).or_insert(0);
                        *most = (*most).max(*value);
                    }
                    if let (Some(&kind), Some(&player)) =
                        (counters.get(&object), players.by_actor.get(&id))
                    {
                        let before = counted.entry((player, kind)).or_insert(0);
                        if value > before {
                            *before = *value;
                            events.push(json!({ "frame": at, "kind": kind, "player": player }));
                        }
                    }
                    None
                }
                Attribute::RigidBody(state) if object == body => {
                    let at = state.location;
                    let place = [at.x * unit, at.y * unit, at.z * unit];
                    let speed = state.linear_velocity.map_or([0.0; 3], |speed| {
                        let unit = if unit > 1.0 { 10.0 } else { 1.0 };
                        [speed.x * unit, speed.y * unit, speed.z * unit]
                    });
                    if ball == Some(id) {
                        ball_state[..3].copy_from_slice(&place);
                        ball_state[3..].copy_from_slice(&speed);
                    } else {
                        places.insert(id, place);
                        speeds.insert(id, speed);
                    }
                    None
                }
                Attribute::Demolish(it) => Some((it.attacker.0, it.victim.0)),
                Attribute::DemolishFx(it) => Some((it.attacker.0, it.victim.0)),
                Attribute::DemolishExtended(it) => Some((it.attacker.actor.0, it.victim.actor.0)),
                _ => None,
            };
            if let Some(pair) = demolition {
                let last = demolitions.insert(pair, at);
                wrecks.insert(pair.1);
                let victim = driver(pair.1);
                if victim.is_some() && last.is_none_or(|last| at - last > SAME_DEMOLITION) {
                    events.push(json!({
                        "frame": at,
                        "kind": "demolition",
                        "player": driver(pair.0),
                        "other": victim,
                    }));
                }
            }
        }

        // Here, since one may still move in the frame of its demolition or the next.
        for car in &wrecks {
            places.remove(car);
            speeds.remove(car);
        }

        ball_track.push(ball_state);
        if in_play {
            play_seconds += frame.delta;
            match play.last_mut() {
                Some([_, end]) if *end == at => *end = at + 1,
                _ => play.push([at, at + 1]),
            }
            if let (true, Some(team)) = (hit, last_team) {
                possession[team] += frame.delta;
            }
            // The blue team defends the negative side.
            let y = ball_state[1];
            if y != 0.0 && !y.is_nan() {
                territory[usize::from(y < 0.0)] += frame.delta;
            }
        }
        // Those who came later were nowhere until then.
        car_tracks.resize_with(players.known.len(), || vec![NOWHERE; at]);
        for track in &mut car_tracks {
            track.push(NOWHERE);
        }
        speed_tracks.resize_with(players.known.len(), || vec![[0.0; 3]; at]);
        for track in &mut speed_tracks {
            track.push([0.0; 3]);
        }
        boost_tracks.resize_with(players.known.len(), || vec![f32::NAN; at]);
        for track in &mut boost_tracks {
            track.push(f32::NAN);
        }
        for tank in tanks.values().filter(|tank| tank.told) {
            if let Some(player) = tank.car.and_then(driver) {
                boost_tracks[player][at] = tank.left / FULL_TANK * 100.0;
            }
        }
        for (car, place) in &places {
            if let Some(player) = driver(*car) {
                let [x, y, z] = speeds.get(car).copied().unwrap_or_default();
                car_tracks[player][at] = *place;
                speed_tracks[player][at] = [x, y, z];
                if in_play {
                    drives[player].seconds += frame.delta;
                    drives[player].speeds += (x * x + y * y + z * z).sqrt() * KMH * frame.delta;
                }
            }
        }
    }

    drives.resize(players.known.len(), Drive::default());
    let known: Vec<_> = players
        .known
        .iter()
        .zip(&drives)
        .enumerate()
        .map(|(index, ((name, team), drive))| {
            // Nothing for a player means zero, but only if the game counts it.
            let [demolitions, touches] = [0, 1].map(|total| {
                (totals[total] >= 0).then(|| summed.get(&(index, total)).copied().unwrap_or(0))
            });
            json!({
                "name": name,
                "team": team,
                "boost": drive.boost / FULL_TANK * 100.0,
                "seconds": drive.seconds,
                "speeds": drive.speeds,
                "demolitions": demolitions,
                "touches": touches,
            })
        })
        .collect();
    Ok(Decoded {
        story: json!({
            "frames": ball_track.len(),
            "players": known,
            "teams": team_names,
            "events": events,
            "playlist": playlist,
            "clock": ticks,
            "playSeconds": play_seconds,
            "play": play,
            "possession": possession,
            "territory": territory,
        }),
        ball: ball_track,
        cars: car_tracks,
        speeds: speed_tracks,
        boosts: boost_tracks,
    })
}

/// Gives a place to write the file in.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(size: usize) -> *mut u8 {
    Box::leak(vec![0; size].into_boxed_slice()).as_mut_ptr()
}

/// Gives the size of a JSON text, the text, zeros up to a multiple of four bytes,
/// then the places as numbers. Nothing is freed: the plugin forgets the whole
/// memory after each file.
///
/// # Safety
/// `file` was given by `alloc` for `size` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn run(file: *const u8, size: usize) -> *const u8 {
    // SAFETY: promised by the caller.
    let file = unsafe { std::slice::from_raw_parts(file, size) };
    let (story, numbers) = match decode(file) {
        Ok(found) => {
            let mut numbers: Vec<f32> = found.ball.into_iter().flatten().collect();
            numbers.extend(found.cars.into_iter().flatten().flatten());
            numbers.extend(found.speeds.into_iter().flatten().flatten());
            numbers.extend(found.boosts.into_iter().flatten());
            (found.story, numbers)
        }
        Err(error) => (json!({ "error": error }), Vec::new()),
    };
    given(&story, &numbers)
}

/// Gives what `measure` says, laid out as `run` does.
///
/// # Safety
/// `file` was given by `alloc` for `size` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn run_measure(file: *const u8, size: usize) -> *const u8 {
    // SAFETY: promised by the caller.
    let file = unsafe { std::slice::from_raw_parts(file, size) };
    given(
        &measure(file).unwrap_or_else(|error| json!({ "error": error })),
        &[],
    )
}

fn given(story: &Value, numbers: &[f32]) -> *const u8 {
    let text = story.to_string();
    let mut answer = Vec::with_capacity(text.len() + 8 + numbers.len() * 4);
    answer.extend((text.len() as u32).to_le_bytes());
    answer.extend(text.bytes());
    answer.resize(answer.len().next_multiple_of(4), 0);
    answer.extend(numbers.iter().flat_map(|number| number.to_le_bytes()));
    // Read as numbers on the other side, so its start has to be a multiple of four.
    let words: Vec<u32> = answer
        .chunks_exact(4)
        .map(|bytes| u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
        .collect();
    Box::leak(words.into_boxed_slice()).as_ptr().cast()
}
