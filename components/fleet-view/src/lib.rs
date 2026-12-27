//! Read-only reconciliation of authorized Fleet View snapshots.
//! Adapted from Aiur V0's src/lib/aiur/gateway/reconcile_policy.rs at
//! be8676b3be01919d599e82492bc8e64ec71921fc (Apache-2.0, see LICENSE and NOTICE).

use std::collections::{BTreeMap, BTreeSet};

/// An authorized project and a gateway identity bound to one instance and boot.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub struct Source<'a> {
    /// Canonical project identity.
    pub project: &'a str,
    /// Immutable gateway identity, never a display label.
    pub gateway: &'a str,
}

/// Observed work status, independent of connectivity or claim authority.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub enum Activity<'a> {
    /// The original submission is unresolved.
    Pending,
    /// A worker was running when observed.
    Running,
    /// A queue entry can exist without a worker.
    Waiting {
        /// Owner-supplied reason for the delay.
        reason: &'a str,
        /// Proposed next action.
        next: &'a str,
    },
    /// The owner has reported completion.
    Complete,
}

/// A permitted child, with its original gateway even when mirrored.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub struct Child<'a> {
    /// Stable attempt identity within the project and ticket.
    pub attempt: &'a str,
    /// Gateway that owns the child.
    pub gateway: &'a str,
    /// Role at observation.
    pub role: &'a str,
    /// Time of the last update in milliseconds.
    pub observed_ms: u64,
    /// Time of acknowledged stop, if known.
    pub stop_ack_ms: Option<u64>,
}

/// Exact claim evidence for the separate Work Claims comparison.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub struct Claim<'a> {
    /// Preserve the original unsigned decimal generation without rounding.
    pub generation: &'a str,
    /// A permitted holder identity or an explicit release.
    pub owner: Option<&'a str>,
}

impl Claim<'_> {
    /// Accept only a canonical unsigned decimal generation. Retain malformed evidence for review.
    pub(crate) fn exact_generation(self) -> Option<u64> {
        let number = self.generation.parse::<u64>().ok()?;
        (number.to_string() == self.generation).then_some(number)
    }
}

/// A scoped report. Multiple observations may name one ticket.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Observation<'a> {
    /// Opaque work ID.
    pub work: &'a str,
    /// Status supplied by the work owner.
    pub activity: Activity<'a>,
    /// Absolute deadline in milliseconds.
    pub deadline_ms: Option<u64>,
    /// Dated attempt evidence when present.
    pub child: Option<Child<'a>>,
    /// A report and its own observation time in milliseconds. None means no claim evidence.
    pub claim: Option<(Claim<'a>, u64)>,
}

/// A host's existing capacity reading for display.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Capacity<'a> {
    /// One identity per shared budget and boot.
    pub budget: &'a str,
    /// Maximum sessions reported by the host.
    pub session_ceiling: u32,
    /// Whether the build resource was full.
    pub build_full: bool,
    /// Observation time in milliseconds.
    pub observed_ms: u64,
}

/// Saved page already filtered to the reader's permitted fields.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct PeerSnapshot<'a> {
    /// Project and gateway for every item on this page.
    pub source: Source<'a>,
    /// Connectivity at the time of the read.
    pub connected: bool,
    /// False if part of the page is unavailable.
    pub complete: bool,
    /// Time of the progress snapshot in milliseconds.
    pub observed_ms: u64,
    /// A complete page may contain zero items.
    pub items: &'a [Observation<'a>],
    /// Owner-supplied facts, never a reservation.
    pub capacity: Option<Capacity<'a>>,
}

/// Provenance and freshness of a single observation.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub struct Evidence<'a> {
    /// Reporting gateway.
    pub gateway: &'a str,
    /// Connectivity independent of age.
    pub connected: bool,
    /// Original observation time in milliseconds.
    pub observed_ms: u64,
    /// Unknown when the observation is in the future.
    pub age_ms: Option<u64>,
    /// Connected and within the caller's freshness bound.
    pub fresh: bool,
}

/// One display row. The selected progress source cannot decide ownership.
#[derive(Debug, Eq, PartialEq)]
pub struct Row<'a> {
    /// Selected progress report.
    pub source: Evidence<'a>,
    /// Status from that same report.
    pub activity: Activity<'a>,
    /// Earliest observed deadline, including waiting work.
    pub deadline_ms: Option<u64>,
    /// Progress sources for this ticket.
    pub sources: BTreeSet<Evidence<'a>>,
    /// Latest child evidence by scoped attempt.
    pub children: BTreeMap<&'a str, Child<'a>>,
    /// Attempts with incompatible origin gateways. Never infer ownership or a stop from these.
    pub conflicting_children: BTreeSet<&'a str>,
    /// Every distinct claim with its own dated sources. No entry means missing history.
    pub claims: BTreeMap<Claim<'a>, BTreeSet<Evidence<'a>>>,
}

/// Deterministic observation-only result.
#[derive(Debug, Default, Eq, PartialEq)]
pub struct Fleet<'a> {
    /// Rows by the exact (project, work) pair.
    pub rows: BTreeMap<(&'a str, &'a str), Row<'a>>,
    /// Projects with complete, fresh, empty reports from every requested source.
    pub empty: BTreeSet<&'a str>,
    /// Authorized sources with no contact, even if they have dated rows.
    pub missing: BTreeSet<Source<'a>>,
    /// A requested source is missing, incomplete, stale or inconsistent.
    pub partial: bool,
    /// Freshest reading and age per budget. None if unavailable or the newest readings conflict.
    pub capacity: BTreeMap<&'a str, Option<(Capacity<'a>, u64)>>,
}

impl<'a> PeerSnapshot<'a> {
    fn evidence(&self, at: u64, now: u64, stale: u64) -> Evidence<'a> {
        let age_ms = now.checked_sub(at);
        Evidence {
            gateway: self.source.gateway,
            connected: self.connected,
            observed_ms: at,
            age_ms,
            fresh: self.connected && age_ms.is_some_and(|age| age <= stale),
        }
    }
}

// Keep V0's current, active, dated, gateway order for progress. No owner inference here.
fn rank<'a>(source: Evidence<'a>, activity: Activity<'a>) -> impl Ord + 'a {
    let date = source.age_ms.map(|_| source.observed_ms);
    (source.fresh, activity == Activity::Running, date, source, activity)
}

impl<'a> Row<'a> {
    fn observe(&mut self, source: Evidence<'a>, item: Observation<'a>) {
        if rank(source, item.activity) > rank(self.source, self.activity) {
            self.source = source;
            self.activity = item.activity;
        }
        self.sources.insert(source);
        self.deadline_ms = self.deadline_ms.into_iter().chain(item.deadline_ms).min();
    }

    fn record_child(&mut self, child: Child<'a>) -> bool {
        if self.conflicting_children.contains(child.attempt) {
            return false;
        }
        if self.children.get(child.attempt).is_some_and(|c| c.gateway != child.gateway) {
            self.children.remove(child.attempt);
            self.conflicting_children.insert(child.attempt);
            return false;
        }
        let saved = self.children.entry(child.attempt).or_insert(child);
        // A late mirror can have a newer timestamp and still lack the stop receipt.
        let stopped = saved.stop_ack_ms.max(child.stop_ack_ms);
        if (child.observed_ms, child) > (saved.observed_ms, *saved) {
            *saved = child;
        }
        saved.stop_ack_ms = stopped;
        true
    }
}

impl<'a> Fleet<'a> {
    fn record_capacity(
        &mut self,
        sample: Capacity<'a>,
        current: bool,
        now: u64,
        stale: u64,
        newest: &mut BTreeMap<&'a str, u64>,
    ) {
        if sample.budget.trim().is_empty() {
            self.partial = true;
            return;
        }
        let shared = self.capacity.entry(sample.budget).or_default();
        let Some(age) = now.checked_sub(sample.observed_ms).filter(|age| current && *age <= stale)
        else { return };
        let reading = Some((sample, age));
        match newest.get(sample.budget).copied() {
            Some(t) if t > sample.observed_ms => {}
            Some(t) if t == sample.observed_ms => {
                // A third mirror of either side cannot settle a same-time disagreement.
                if *shared != reading {
                    *shared = None;
                }
            }
            _ => {
                newest.insert(sample.budget, sample.observed_ms);
                *shared = reading;
            }
        }
    }
}

/// Combine saved reports in the caller's current authorized scope without polling.
/// Supply the exact expected project and gateway pairs after checking access. A missing
/// page is omitted from peers. A disconnected page retains its last permitted evidence.
/// Times and freshness limits use milliseconds. Claim ordering belongs to the classifier.
pub fn fleet<'a>(
    scope: &[Source<'a>],
    peers: &[PeerSnapshot<'a>],
    as_of_ms: u64,
    stale_ms: u64,
) -> Fleet<'a> {
    let mut view = Fleet::default();
    let mut uncertain = BTreeSet::new();
    let mut capacity_dates = BTreeMap::new();
    for &source in scope {
        if source.project.trim().is_empty() || source.gateway.trim().is_empty() {
            uncertain.insert(source.project);
            view.partial = true;
            continue;
        }
        view.empty.insert(source.project);
        view.missing.insert(source);
    }
    let allowed = view.missing.clone();
    let mut latest = BTreeMap::new();
    for page in peers.iter().filter(|p| allowed.contains(&p.source)) {
        let key = (page.observed_ms <= as_of_ms, page.observed_ms);
        if !key.0 {
            uncertain.insert(page.source.project);
            view.partial = true;
        }
        let date = latest.entry(page.source).or_insert(key);
        *date = key.max(*date);
    }
    for page in peers {
        let source = page.source;
        if latest.get(&source) != Some(&(page.observed_ms <= as_of_ms, page.observed_ms)) {
            continue;
        }
        let stamp = page.evidence(page.observed_ms, as_of_ms, stale_ms);
        if page.connected {
            view.missing.remove(&source);
        }
        let gap = !stamp.fresh || !page.complete;
        view.partial |= gap;
        if gap || !page.items.is_empty() {
            view.empty.remove(source.project);
        }
        if let Some(sample) = page.capacity {
            view.record_capacity(sample, stamp.fresh, as_of_ms, stale_ms, &mut capacity_dates);
        }
        for &item in page.items {
            if item.work.trim().is_empty() {
                view.partial = true;
                continue;
            }
            let row = view.rows.entry((source.project, item.work)).or_insert_with(|| Row {
                source: stamp,
                activity: item.activity,
                deadline_ms: None,
                sources: BTreeSet::new(),
                claims: BTreeMap::new(),
                children: BTreeMap::new(),
                conflicting_children: BTreeSet::new(),
            });
            row.observe(stamp, item);
            if let Some((claim, at)) = item.claim {
                let evidence = page.evidence(at, as_of_ms, stale_ms);
                view.partial |= claim.exact_generation().is_none() || at > as_of_ms;
                row.claims.entry(claim).or_default().insert(evidence);
            }
            if let Some(child) = item.child {
                let origin = Source { gateway: child.gateway, ..source };
                if !allowed.contains(&origin) || child.attempt.trim().is_empty()
                    || child.observed_ms > as_of_ms
                    || child.stop_ack_ms.is_some_and(|at| at > as_of_ms)
                {
                    view.partial = true;
                    continue;
                }
                if !row.record_child(child) {
                    view.partial = true;
                }
            }
        }
    }
    for source in &view.missing {
        view.empty.remove(source.project);
    }
    view.empty.retain(|project| !uncertain.contains(project));
    view.partial |= !view.missing.is_empty() || view.capacity.values().any(Option::is_none);
    view
}

#[cfg(test)]
mod tests;
