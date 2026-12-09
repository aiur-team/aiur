use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, BufRead};

type Span = (i64, i64);
const TICK: i64 = 5_000;
const HOUR: i64 = 3_600_000;

#[path = "experiment_availability/history.rs"]
mod history;
use history::History;

#[derive(Default)]
struct Series {
    observed: Vec<Span>,
    active: Vec<Span>,
    starts: Vec<i64>,
    partial: bool,
}

fn sample_end(at: i64, next: i64) -> i64 {
    if next - at <= 2 * TICK {
        next
    } else {
        at + TICK
    }
}

fn active_intervals(states: &BTreeMap<i64, bool>, end: i64) -> Vec<Span> {
    let mut open = None;
    let mut spans = Vec::new();
    for (&at, &active) in states.range(..end) {
        if active {
            open.get_or_insert(at);
        } else if let Some(from) = open.take() {
            spans.push((from, at));
        }
    }
    spans.extend(open.map(|from| (from, end)));
    spans
}

fn union(mut spans: Vec<Span>, start: i64, end: i64) -> Vec<Span> {
    spans.sort_unstable();
    let mut merged: Vec<Span> = Vec::new();
    for (lo, hi) in spans {
        let (lo, hi) = (lo.max(start), hi.min(end));
        if hi <= lo {
            continue;
        }
        match merged.last_mut() {
            Some(last) if last.1 >= lo => last.1 = last.1.max(hi),
            _ => merged.push((lo, hi)),
        }
    }
    merged
}

fn bucket(at: i64) -> i64 {
    at.div_euclid(HOUR) * HOUR
}

fn bucket_spans(spans: Vec<Span>, start: i64, end: i64) -> BTreeMap<i64, i64> {
    let mut totals = BTreeMap::new();
    for (mut at, finish) in union(spans, start, end) {
        while at < finish {
            let hour = bucket(at);
            let stop = finish.min(hour + HOUR);
            *totals.entry(hour).or_default() += stop - at;
            at = stop;
        }
    }
    totals
}

fn emit(metric: &str, series: Series, start: i64, end: i64) {
    let episodes = union(series.active, i64::MIN, end);
    let observed_starts: BTreeSet<_> = series.starts.into_iter().collect();
    let mut starts: BTreeMap<i64, i64> = BTreeMap::new();
    for &(at, _) in &episodes {
        if (start..end).contains(&at) && observed_starts.contains(&at) {
            *starts.entry(bucket(at)).or_default() += 1;
        }
    }
    let active = bucket_spans(episodes, start, end);
    let observed = bucket_spans(series.observed, start, end);
    let partial = series.partial || observed.values().sum::<i64>() < end - start;
    println!("{metric}\tcoverage\t{partial}");
    for (hour, measured) in observed {
        let minutes = active.get(&hour).copied().unwrap_or(0);
        let events = starts.get(&hour).copied().unwrap_or(0);
        println!("{metric}\t{hour}\t{measured}\t{minutes}\t{events}");
    }
}

fn main() -> io::Result<()> {
    let mut args = std::env::args()
        .skip(1)
        .map(|arg| arg.parse::<i64>().unwrap());
    let (start, end) = (args.next().unwrap(), args.next().unwrap());
    let mut history = History::default();
    for line in io::stdin().lock().lines() {
        let line = line?;
        if line.is_empty() {
            break;
        }
        history
            .row(&line)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "availability record"))?;
    }
    emit("daemon_down_minutes", history.downtime(end), start, end);
    emit("fleet_pause_events", history.pauses(start, end), start, end);
    Ok(())
}
