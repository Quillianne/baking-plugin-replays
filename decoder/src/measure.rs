//! What each player did and how the goals came, worked out by
//! [subtr-actor](https://docs.rs/subtr-actor). It takes much longer than the rest.

use boxcars::ParserBuilder;
use serde_json::{Map, Value, json};
use subtr_actor::StatsCollector;

/// What is told of each player.
const OF_PLAYERS: [&str; 7] = [
    "boost",
    "movement",
    "positioning",
    "rotation",
    "fifty_fifty",
    "pass",
    "expected_goals",
];
/// What a goal can be, and the word for it.
const GOALS: [(&str, &str); 7] = [
    ("kickoff_goal", "kickoff"),
    ("counter_attack_goal", "counterAttack"),
    ("sustained_pressure_goal", "pressure"),
    ("passing_goal", "pass"),
    ("high_aerial_goal", "highBall"),
    ("long_distance_goal", "longDistance"),
    ("empty_net_goal", "emptyNet"),
];
/// From the gauge of the game, up to 255, to the one that players see.
const GAUGE: f64 = 100.0 / 255.0;
/// From the unit of the game to metres, then per second to km/h.
const METRES: f64 = 0.01;
const KMH: f64 = 0.036;

const SIDES: [&str; 2] = ["team_zero", "team_one"];

pub fn measure(file: &[u8]) -> Result<Value, String> {
    let replay = ParserBuilder::new(file)
        .must_parse_network_data()
        .parse()
        .map_err(|error| error.to_string())?;
    let modules = OF_PLAYERS.into_iter().chain(["core", "kickoff"]);
    let modules = modules.chain(GOALS.map(|(module, _)| module)).chain(["touch"]);
    let found = StatsCollector::with_builtin_module_names(modules)
        .and_then(|collector| collector.get_stats(&replay))
        .map_err(|error| format!("{:?}", error.variant))?;
    let found = serde_json::to_value(found).map_err(|error| error.to_string())?;

    let modules = &found["modules"];

    // Those without a team are not told.
    let mut ids: Vec<(&Value, &Value)> = Vec::new();
    let mut players = Vec::new();
    for (team, side) in SIDES.into_iter().enumerate() {
        for player in list(&found["replay_meta"][side]) {
            ids.push((&player["remote_id"], &player["name"]));
            let of = |module: &str| Counts::of(&modules[module], &player["remote_id"]);
            if let Some(mut measures) = told(of) {
                measures.insert("name".into(), player["name"].clone());
                measures.insert("team".into(), team.into());
                players.push(measures);
            }
        }
    }
    let name = |id: &Value| {
        let known = ids.iter().find(|(known, _)| *known == id);
        known.map_or(Value::Null, |(_, name)| (*name).clone())
    };
    let events = |module: &str| list(&modules[module]["events"]).iter();

    let goals: Vec<_> = list(&modules["core"]["goal_context"])
        .iter()
        .enumerate()
        .map(|(index, goal)| {
            let is = |module| events(module).any(|event| event["goal_index"] == index);
            let kinds = GOALS.iter().filter(|(module, _)| is(module));
            let tags: Vec<_> = kinds.map(|(_, tag)| tag).collect();
            json!({ "frame": goal["frame"], "tags": tags })
        })
        .collect();
    let kickoffs = events("kickoff").map(|event| {
        json!({
            "kind": "kickoff",
            "frame": event["first_touch_frame"],
            "player": name(&event["first_touch_player"]),
            "team": match event["kickoff_possession_outcome"].as_str() {
                Some("team_zero_possession") => Some(0),
                Some("team_one_possession") => Some(1),
                _ => None,
            },
        })
    });
    let duels = events("fifty_fifty").map(|event| {
        let [blue, orange] = SIDES.map(|side| name(&event[format!("{side}_player")]));
        let winner = event["winning_team_is_team_0"].as_bool();
        let team = winner.map(|is_blue| i32::from(!is_blue));
        let (player, other) = if team == Some(1) {
            (orange, blue)
        } else {
            (blue, orange)
        };
        json!({
            "kind": "duel",
            "frame": event["start_frame"],
            "player": player,
            "team": team,
            "other": other,
        })
    });
    let passes = events("pass").map(|event| {
        json!({
            "kind": "pass",
            "frame": event["frame"],
            "player": name(&event["passer"]),
            "team": event["is_team_0"].as_bool().map(|is_blue| i32::from(!is_blue)),
            "other": name(&event["receiver"]),
        })
    });
    // Some kick-offs are never touched.
    let plays: Vec<_> = kickoffs
        .chain(duels)
        .chain(passes)
        .filter(|play| play["frame"].is_u64())
        .collect();
    let touches: Vec<_> = events("touch")
        .filter_map(|touch| {
            let team = i32::from(!touch["is_team_0"].as_bool()?);
            Some(json!([touch["frame"].as_u64()?, team]))
        })
        .collect();
    let chances = SIDES.map(|side| &modules["expected_goals"][side]);
    let expected = is_known(chances[0]).then(|| chances.map(|team| hundredth(&team["xg"])));
    Ok(json!({
        "players": players,
        "goals": goals,
        "plays": plays,
        "expected": expected,
        "touches": touches,
    }))
}

/// The model only knows matches of two against two, and says nothing of others.
fn is_known(chances: &Value) -> bool {
    chances["evaluated_touch_count"].as_u64().unwrap_or(0) > 0
}

fn hundredth(value: &Value) -> f64 {
    (value.as_f64().unwrap_or(0.0) * 100.0).round() / 100.0
}

/// `None` for someone who never drove.
fn told<'a>(of: impl Fn(&str) -> Counts<'a>) -> Option<Map<String, Value>> {
    let [
        boost,
        movement,
        positioning,
        rotation,
        duels,
        passes,
        chances,
    ] = OF_PLAYERS.map(of);
    let seconds = movement.get("tracked_time");
    if seconds == 0.0 {
        return None;
    }
    let gauge = |name| tenth(boost.get(name) * GAUGE);
    let moving = |name| part(movement.get(name), seconds);
    let roles = ["time_first_man", "time_second_man", "time_third_man"];
    let in_a_role = roles.iter().map(|name| rotation.get(name)).sum();
    let role = |index: usize| part(rotation.get(roles[index]), in_a_role);
    let measures = json!({
        "seconds": tenth(seconds),
        "boost": gauge("amount_used"),
        "collected": gauge("amount_collected"),
        "stolen": gauge("amount_stolen"),
        "bigPads": boost.get("big_pads_collected") as u32,
        "smallPads": boost.get("small_pads_collected") as u32,
        "empty": tenth(boost.get("time_zero_boost")),
        "full": tenth(boost.get("time_hundred_boost")),
        "speed": tenth(movement.get("speed_integral") / seconds * KMH),
        "distance": (movement.get("total_distance") * METRES).round(),
        "supersonic": moving("time_supersonic_speed"),
        "ground": moving("time_on_ground"),
        "lowAir": moving("time_low_air"),
        "highAir": moving("time_high_air"),
        "behindBall": part(positioning.get("time_behind_ball"), positioning.get("tracked_time")),
        "first": role(0),
        "second": role(1),
        "third": role(2),
        "duels": duels.get("count") as u32,
        "duelsWon": duels.get("wins") as u32,
        "passes": passes.get("completed_pass_count") as u32,
        "expected": (chances.get("xg") * 100.0).round() / 100.0,
    });
    match measures {
        Value::Object(measures) => Some(measures),
        _ => None,
    }
}

/// What a module says of a player.
struct Counts<'a>(Option<&'a Value>);

impl<'a> Counts<'a> {
    fn of(module: &'a Value, id: &Value) -> Self {
        let mut players = list(&module["player_stats"]).iter();
        Self(
            players
                .find(|player| player["player_id"] == *id)
                .map(|player| &player["stats"]),
        )
    }

    fn get(&self, name: &str) -> f64 {
        self.0.and_then(|stats| stats[name].as_f64()).unwrap_or(0.0)
    }
}

fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

fn tenth(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

/// From 0 to 1, or nothing when there is no whole.
fn part(value: f64, whole: f64) -> Option<f64> {
    (whole > 0.0).then(|| (value / whole * 1000.0).round() / 1000.0)
}
