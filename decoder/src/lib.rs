//! Reads what happens in a whole `.replay` file, with
//! [boxcars](https://docs.rs/boxcars), so that the plugin only has to look at
//! positions and names.

use std::collections::HashMap;

use boxcars::{Attribute, ParserBuilder};
use serde_json::{Value, json};

/// Counters of a player, which the game repeats now and then.
const COUNTERS: [(&str, &str); 6] = [
    ("MatchGoals", "goal"),
    ("MatchAssists", "assist"),
    ("MatchSaves", "save"),
    ("MatchEpicSaves", "epicSave"),
    ("MatchShots", "shot"),
    ("MatchCrossbarHits", "crossbar"),
];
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
    let balls = starting("Archetypes.Ball.");
    let teams = starting("Archetypes.Teams.Team");
    let player_name = object("Engine.PlayerReplicationInfo:PlayerName");
    let player_team = object("Engine.PlayerReplicationInfo:Team");
    let car_player = object("Engine.Pawn:PlayerReplicationInfo");
    let body = object("TAGame.RBActor_TA:ReplicatedRBState");
    // Files from before 2018 count in another unit.
    let unit = if replay.net_version.unwrap_or(0) < 5 {
        100.0
    } else {
        1.0
    };

    let mut players = Players::default();
    let mut team_actors: HashMap<i32, i32> = HashMap::new();
    let mut team_of: HashMap<i32, i32> = HashMap::new();
    let mut cars: HashMap<i32, i32> = HashMap::new();
    let mut places: HashMap<i32, [f32; 3]> = HashMap::new();
    let mut ball: Option<i32> = None;
    let mut ball_state = [f32::NAN; 6];
    let mut counted: HashMap<(usize, &str), i32> = HashMap::new();
    let mut demolitions: HashMap<(i32, i32), usize> = HashMap::new();
    let mut events = Vec::new();
    let mut ball_track = Vec::with_capacity(network.frames.len());
    let mut car_tracks: Vec<Vec<[f32; 3]>> = Vec::new();

    for (at, frame) in network.frames.iter().enumerate() {
        for actor in &frame.deleted_actors {
            places.remove(&actor.0);
            if ball == Some(actor.0) {
                ball = None;
                ball_state = [f32::NAN; 6];
            }
        }
        for actor in &frame.new_actors {
            let (id, object) = (actor.actor_id.0, actor.object_id.0);
            places.remove(&id);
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
                Attribute::ActiveActor(player) if object == car_player && player.active => {
                    cars.insert(id, player.actor.0);
                }
                Attribute::ActiveActor(team) if object == player_team && team.active => {
                    team_of.insert(id, team.actor.0);
                }
                _ => {}
            }
        }
        for (actor, team) in &team_of {
            if let (Some(&index), Some(&number)) =
                (players.by_actor.get(actor), team_actors.get(team))
            {
                players.known[index].1 = Some(number);
            }
        }

        let driver = |car: i32| players.by_actor.get(cars.get(&car)?).copied();
        for update in &frame.updated_actors {
            let (id, object) = (update.actor_id.0, update.object_id.0);
            let demolition = match &update.attribute {
                Attribute::Int(value) => {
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
                    if ball == Some(id) {
                        let speed = state.linear_velocity.map_or([0.0; 3], |speed| {
                            let unit = if unit > 1.0 { 10.0 } else { 1.0 };
                            [speed.x * unit, speed.y * unit, speed.z * unit]
                        });
                        ball_state[..3].copy_from_slice(&place);
                        ball_state[3..].copy_from_slice(&speed);
                    } else {
                        places.insert(id, place);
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

        ball_track.push(ball_state);
        // Those who came later were nowhere until then.
        car_tracks.resize_with(players.known.len(), || vec![NOWHERE; at]);
        for track in &mut car_tracks {
            track.push(NOWHERE);
        }
        for (car, place) in &places {
            if let Some(player) = driver(*car) {
                car_tracks[player][at] = *place;
            }
        }
    }

    let known: Vec<_> = players
        .known
        .iter()
        .map(|(name, team)| json!({ "name": name, "team": team }))
        .collect();
    Ok(Decoded {
        story: json!({ "frames": ball_track.len(), "players": known, "events": events }),
        ball: ball_track,
        cars: car_tracks,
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
            (found.story, numbers)
        }
        Err(error) => (json!({ "error": error }), Vec::new()),
    };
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
