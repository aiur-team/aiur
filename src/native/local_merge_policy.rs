//! Policy for the daemon's local merge queue. The caller retains the facts and
//! executes the returned decisions; this program never reads the network.
use std::collections::HashSet;
use std::str::FromStr;

const MAX_LANES: usize = 4;
const LANE_MS: i64 = 30 * 60 * 1000;
const HOLD_MS: i64 = 5 * 60 * 1000;
const ADMISSION_REQUESTS: usize = 16;
const GATE_ATTEMPTS: usize = 3;

fn parse<T: FromStr>(value: &str) -> Result<T, ()> {
    value.parse().map_err(|_| ())
}

fn ticket_ready(args: &[String]) -> Result<&str, ()> {
    match args {
        [kind] if kind == "unlinked" => Ok("allow"),
        [kind, state, paused, held] if kind == "linked" => {
            let ready = matches!(state.as_str(), "ci-wait" | "human-review" | "merging")
                && paused == "false"
                && held == "false";
            Ok(if ready { "allow" } else { "hold" })
        }
        _ => Err(()),
    }
}

fn gate_result(args: &[String]) -> Result<&str, ()> {
    let [report, verdict, attempt] = args else {
        return Err(());
    };
    match (report.as_str(), verdict.as_str()) {
        ("retry", "failed") if parse::<usize>(attempt)? < GATE_ATTEMPTS => Ok("retry"),
        (_, "failed") => Ok("failed"),
        ("passed" | "suspected_flake", "passed") => Ok("ok"),
        _ => Err(()),
    }
}

fn gate_plan(args: &[String]) -> Result<String, ()> {
    let mut labels = HashSet::new();
    let mut lanes = HashSet::new();
    let mut gates = Vec::new();
    for item in args {
        let fields: Vec<_> = item.splitn(3, ':').collect();
        match fields.as_slice() {
            ["label", lane] => {
                labels.insert(*lane);
            }
            ["lane", lane] => {
                lanes.insert(*lane);
            }
            ["gate", lane, name] => gates.push((*lane, *name)),
            _ => return Err(()),
        }
    }
    let mut matches = lanes.intersection(&labels);
    let lane = matches.next().copied().unwrap_or("");
    if matches.next().is_some() {
        return Ok("hold".to_owned());
    }
    let mut names: Vec<_> = gates
        .into_iter()
        .filter(|(scope, _)| scope.is_empty() || *scope == lane)
        .map(|(_, name)| name)
        .collect();
    names.sort_unstable();
    Ok(format!("lane:{lane} {}", names.join(" ")))
}

fn merge_order(args: &[String]) -> Result<String, ()> {
    let [now, ..] = args else {
        return Err(());
    };
    let now = parse::<i64>(now)?;
    let mut active = HashSet::new();
    let mut entries = Vec::new();
    for item in &args[1..] {
        let fields: Vec<_> = item.split(':').collect();
        match fields.as_slice() {
            ["active", lane] => {
                active.insert(*lane);
            }
            ["entry", lane, id, retry_at] if parse::<i64>(retry_at)? <= now => {
                entries.push((parse::<usize>(id)?, *lane));
            }
            ["entry", _, _, _] => {}
            _ => return Err(()),
        }
    }
    entries.sort_unstable();
    let available = MAX_LANES.saturating_sub(active.len());
    Ok(entries
        .into_iter()
        .filter(|(_, lane)| active.insert(lane))
        .take(available)
        .map(|(id, _)| id.to_string())
        .collect::<Vec<_>>()
        .join(" "))
}

fn publish_order(args: &[String]) -> Result<String, ()> {
    let mut active = HashSet::new();
    let mut entries = Vec::new();
    for item in args {
        let fields: Vec<_> = item.split(':').collect();
        match fields.as_slice() {
            ["active", lane] => {
                active.insert(*lane);
            }
            ["receipt", lane, id, staged_at] => {
                entries.push((parse::<i64>(staged_at)?, parse::<usize>(id)?, *lane));
            }
            _ => return Err(()),
        }
    }
    entries.sort_unstable();
    Ok(entries
        .into_iter()
        .filter(|(_, _, lane)| active.insert(lane))
        .map(|(_, id, _)| id.to_string())
        .collect::<Vec<_>>()
        .join(" "))
}

fn decide(args: &[String]) -> Result<String, ()> {
    let [action, rest @ ..] = args else {
        return Err(());
    };
    match (action.as_str(), rest) {
        ("limits", []) => Ok(format!("{LANE_MS} {HOLD_MS} {ADMISSION_REQUESTS}")),
        ("ticket", _) => Ok(ticket_ready(rest)?.to_owned()),
        ("gate-result", _) => Ok(gate_result(rest)?.to_owned()),
        ("merge-order", _) => merge_order(rest),
        ("publish-order", _) => publish_order(rest),
        ("observation", [state, base, target, draft]) => {
            Ok(if state == "OPEN" && base == target && draft == "false" {
                "allow"
            } else {
                "hold"
            }
            .to_owned())
        }
        ("landing-facts", [same_head, merge_queue, no_hosted_checks]) => Ok(if same_head == "true"
            && merge_queue == "false"
            && no_hosted_checks == "true"
        {
            "allow"
        } else {
            "hold"
        }
        .to_owned()),
        ("gate-plan", _) => gate_plan(rest),
        _ => Err(()),
    }
}

fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    match decide(&args) {
        Ok(output) => println!("{output}"),
        Err(()) => std::process::exit(2),
    }
}
