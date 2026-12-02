use super::{active_intervals, sample_end, Series, Span, TICK};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Default)]
pub(super) struct History {
    ticks: BTreeMap<String, BTreeMap<i64, bool>>,
    pause: BTreeMap<String, BTreeMap<i64, bool>>,
    samples: BTreeMap<String, BTreeMap<i64, PauseSample>>,
    starts: BTreeMap<i64, BTreeSet<String>>,
    stops: BTreeMap<String, i64>,
    stalls: BTreeMap<String, BTreeMap<i64, bool>>,
    outages: Vec<Span>,
}

#[derive(Clone, Copy)]
struct PauseSample {
    active: bool,
    budget: bool,
    legacy: bool,
}

impl History {
    pub(super) fn row(&mut self, line: &str) -> Option<()> {
        let mut fields = line.split('\t');
        let kind = fields.next()?;
        let at = fields.next()?.parse::<i64>().ok()?;
        let arg = fields.next()?;
        match kind {
            "live" | "retained" => {
                let point = self
                    .ticks
                    .entry(arg.to_owned())
                    .or_default()
                    .entry(at)
                    .or_default();
                *point |= kind == "live";
            }
            "pause" | "state" | "legacy" => {
                let active = match fields.next()? {
                    "true" => true,
                    "false" => false,
                    _ => return None,
                };
                if kind == "pause" {
                    self.pause
                        .entry(arg.to_owned())
                        .or_default()
                        .insert(at, active);
                } else {
                    self.samples.entry(arg.to_owned()).or_default().insert(
                        at,
                        PauseSample {
                            active,
                            budget: fields.next()? == "true",
                            legacy: kind == "legacy",
                        },
                    );
                }
            }
            "start" => {
                self.starts.entry(at).or_default().insert(arg.to_owned());
            }
            "stop" => {
                self.stops.insert(arg.to_owned(), at);
            }
            "outage" => self.outages.push((at, arg.parse().ok()?)),
            "stall" | "recovered" => {
                self.stalls
                    .entry(arg.to_owned())
                    .or_default()
                    .insert(at, kind == "stall");
            }
            _ => return None,
        }
        Some(())
    }

    pub(super) fn downtime(&self, end: i64) -> Series {
        let mut series = Series {
            active: self.outages.clone(),
            ..Series::default()
        };
        for (boot, ticks) in &self.ticks {
            let stop = self.stops.get(boot).copied().unwrap_or(end);
            let mut points = ticks.iter().peekable();
            while let Some((&at, &live)) = points.next() {
                let (next, next_live) = points
                    .peek()
                    .map_or((at + TICK, false), |(next, live)| (**next, **live));
                let next = next.min(stop);
                if live && next_live && next - at > 2 * TICK {
                    series.active.push((at + TICK, next));
                }
                series.observed.push((at, sample_end(at, next)));
            }
        }
        series.active.extend(self.shutdowns(end));
        series.active.extend(self.crash_gaps());
        series.active.extend(self.stall_intervals(end));
        series.observed.extend(series.active.iter().copied());
        series
    }

    fn next_boot(&self, boot: &str, at: i64) -> Option<i64> {
        self.starts
            .range(at..)
            .find_map(|(&start, ids)| ids.iter().any(|id| id != boot).then_some(start))
    }

    fn another_running(&self, boot: &str, at: i64) -> bool {
        self.starts.range(..=at).any(|(_, ids)| {
            ids.iter().any(|id| {
                id != boot
                    && self.stops.get(id).is_none_or(|&stop| stop > at)
                    && self
                        .ticks
                        .get(id)
                        .is_some_and(|ticks| ticks.range(at..).next().is_some())
            })
        })
    }

    fn shutdowns(&self, end: i64) -> impl Iterator<Item = Span> + '_ {
        self.stops.iter().filter_map(move |(boot, &at)| {
            (!self.another_running(boot, at)).then(|| (at, self.next_boot(boot, at).unwrap_or(end)))
        })
    }

    fn crash_gaps(&self) -> impl Iterator<Item = Span> + '_ {
        self.starts.iter().flat_map(move |(&start, ids)| {
            ids.iter().filter_map(move |boot| {
                if self.stops.contains_key(boot) {
                    return None;
                }
                let next = self.next_boot(boot, start)?;
                let last = self.ticks.get(boot).and_then(BTreeMap::last_key_value);
                let last = last.map_or(start, |(&at, _)| at.max(start));
                (last < next && !self.another_running(boot, last)).then_some((last, next))
            })
        })
    }

    fn stall_intervals(&self, end: i64) -> impl Iterator<Item = Span> + '_ {
        self.stalls.values().flat_map(move |events| {
            let mut boundaries = events.clone();
            for at in self.starts.keys().chain(self.stops.values()) {
                boundaries.entry(*at).or_insert(false);
            }
            active_intervals(&boundaries, end)
        })
    }

    pub(super) fn pauses(&self, start: i64, end: i64) -> Series {
        let mut series = Series::default();
        for (boot, states) in &self.samples {
            let stop = self.stops.get(boot).copied().unwrap_or(end);
            let mut previous = None;
            let mut points = states.iter().peekable();
            while let Some((&at, &state)) = points.next() {
                let next = points.peek().map_or(at + TICK, |(next, _)| **next);
                let finish = sample_end(at, next).min(stop);
                if finish > start && at < end {
                    series.partial |= state.legacy;
                }
                series.observed.push((at, finish));
                let exact = self
                    .pause
                    .get(boot)
                    .and_then(|points| points.range(..=at).next_back());
                let active = state.budget || (exact.is_none() && state.active);
                if active {
                    series.active.push((at, finish));
                    if previous.is_some_and(|(before, active): (i64, bool)| {
                        !active && at - before <= 2 * TICK
                    }) {
                        series.starts.push(at);
                    }
                }
                previous = Some((at, active));
            }
        }
        for (boot, states) in &self.pause {
            let stop = self.stops.get(boot).copied().unwrap_or_else(|| {
                self.starts
                    .iter()
                    .find_map(|(&at, ids)| {
                        (at > *states.last_key_value()?.0 && !ids.contains(boot)).then_some(at)
                    })
                    .unwrap_or(end)
            });
            let spans = active_intervals(states, stop);
            series.starts.extend(spans.iter().map(|&(at, _)| at));
            series.observed.extend(spans.iter().copied());
            series.active.extend(spans);
        }
        series
    }
}
