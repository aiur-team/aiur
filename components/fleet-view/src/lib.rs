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
    /// Shared readings with age in milliseconds, absent on disagreement.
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

    fn child(&mut self, child: Child<'a>) {
        let saved = self.children.entry(child.attempt).or_insert(child);
        // A late mirror can have a newer timestamp and still lack the stop receipt.
        let stopped = saved.stop_ack_ms.max(child.stop_ack_ms);
        if (child.observed_ms, child) > (saved.observed_ms, *saved) {
            *saved = child;
        }
        saved.stop_ack_ms = stopped;
    }
}

impl<'a> Fleet<'a> {
    fn record_capacity(&mut self, sample: Capacity<'a>, current: bool, now: u64, stale: u64) {
        if sample.budget.trim().is_empty() {
            self.partial = true;
            return;
        }
        let reading = now
            .checked_sub(sample.observed_ms)
            .filter(|age| current && *age <= stale)
            .map(|age| (sample, age));
        let shared = self.capacity.entry(sample.budget).or_insert(reading);
        if *shared != reading {
            *shared = None;
        }
        self.partial |= shared.is_none();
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
    for &source in scope {
        if source.project.trim().is_empty() || source.gateway.trim().is_empty() {
            view.partial = true;
            continue;
        }
        view.empty.insert(source.project);
        view.missing.insert(source);
    }
    let allowed = view.missing.clone();
    let mut latest = BTreeMap::new();
    for page in peers.iter().filter(|p| allowed.contains(&p.source)) {
        let date = latest.entry(page.source).or_insert(0);
        *date = page.observed_ms.max(*date);
    }
    for page in peers {
        let source = page.source;
        if latest.get(&source) != Some(&page.observed_ms) {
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
            view.record_capacity(sample, stamp.fresh, as_of_ms, stale_ms);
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
            });
            row.observe(stamp, item);
            if let Some((claim, at)) = item.claim {
                let evidence = page.evidence(at, as_of_ms, stale_ms);
                view.partial |= claim.exact_generation().is_none();
                row.claims.entry(claim).or_default().insert(evidence);
            }
            if let Some(child) = item.child {
                let origin = Source { gateway: child.gateway, ..source };
                if allowed.contains(&origin) && !child.attempt.trim().is_empty() {
                    row.child(child);
                } else {
                    view.partial = true;
                }
            }
        }
    }
    for source in &view.missing {
        view.empty.remove(source.project);
    }
    view.partial |= !view.missing.is_empty();
    view
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: Source = Source { project: "A", gateway: "one" };
    const B: Source = Source { project: "B", gateway: "two" };
    const QUEUE: Observation = Observation {
        work: "42",
        activity: Activity::Waiting { reason: "build full", next: "retry" },
        deadline_ms: Some(150),
        child: None,
        claim: None,
    };

    fn page<'a>(source: Source<'a>, items: &'a [Observation<'a>]) -> PeerSnapshot<'a> {
        PeerSnapshot {
            source,
            connected: true,
            complete: true,
            observed_ms: 90,
            items,
            capacity: None,
        }
    }

    #[test]
    fn empty_missing_and_waiting_are_distinct_on_every_read() {
        let p = Source { project: "P", gateway: "one" };
        let saved = [page(p, &[]), page(B, &[QUEUE])];
        let first = fleet(&[A, B, p], &saved, 100, 20);
        assert!(first.partial);
        assert_eq!(first.missing, BTreeSet::from([A]));
        assert_eq!(first.empty, BTreeSet::from(["P"]));
        assert_eq!(first.rows.len(), 1);
        let waiting = &first.rows[&("B", "42")];
        assert_eq!(waiting.deadline_ms, Some(150));
        assert_eq!(waiting.activity, QUEUE.activity);
        assert!(waiting.children.is_empty());
        assert_eq!(waiting.source.age_ms, Some(10));
        assert_eq!(first, fleet(&[p, B, A], &saved, 100, 20));
    }

    #[test]
    fn reconnecting_an_empty_peer_closes_only_its_gap() {
        let lost = PeerSnapshot { connected: false, ..page(A, &[]) };
        let before = fleet(&[A, B], &[lost, page(B, &[QUEUE])], 100, 20);
        assert_eq!(before.missing, BTreeSet::from([A]));
        assert!(before.empty.is_empty());
        let after = fleet(&[A, B], &[page(A, &[]), page(B, &[QUEUE])], 100, 20);
        assert_eq!(after.rows, before.rows);
        assert_eq!(after.empty, BTreeSet::from(["A"]));
        assert!(!after.partial);
    }

    const PEER: Source = Source { project: "A", gateway: "two" };
    const CLAIM: Claim = Claim { generation: "9007199254740993", owner: Some("lead") };
    const ONE: Child = Child {
        attempt: "c1",
        gateway: "one",
        role: "test",
        observed_ms: 88,
        stop_ack_ms: None,
    };
    const TWO: Child = Child {
        gateway: "two",
        attempt: "c2",
        observed_ms: 89,
        ..ONE
    };

    fn running(child: Child<'static>) -> Observation<'static> {
        Observation {
            child: Some(child),
            activity: Activity::Running,
            claim: Some((CLAIM, 30)),
            deadline_ms: None,
            ..QUEUE
        }
    }

    #[test]
    fn two_children_one_holder_and_a_mirror_survive_reversal_and_repository_collisions() {
        let first = [running(ONE)];
        let second = [running(TWO), running(ONE)];
        let peers = [page(A, &first), page(PEER, &second), page(B, &[QUEUE])];
        let scope = [A, PEER, B];
        let result = fleet(&scope, &peers, 100, 20);
        let reversed = [running(ONE), running(TWO)];
        let opposite = [page(B, &[QUEUE]), page(PEER, &reversed), page(A, &first)];
        assert_eq!(result, fleet(&scope, &opposite, 100, 20));
        assert_eq!(result.rows.len(), 2);
        let row = &result.rows[&("A", "42")];
        assert_eq!(row.source.gateway, "two");
        assert_eq!(row.activity, Activity::Running);
        assert_eq!(row.sources.len(), 2);
        assert_eq!(row.children, BTreeMap::from([("c1", ONE), ("c2", TWO)]));
        assert_eq!(row.claims.len(), 1);
        assert_eq!(row.claims[&CLAIM].len(), 2);
        for evidence in &row.claims[&CLAIM] {
            assert_eq!(evidence.age_ms, Some(70));
            assert!(!evidence.fresh);
        }
        assert!(result.rows[&("B", "42")].children.is_empty());
        assert!(result.rows[&("B", "42")].claims.is_empty());
    }

    #[test]
    fn a_queued_test_shares_one_display_reading_and_the_previous_boot_cannot_contribute() {
        let budget = Capacity {
            budget: "host-1/boot-1",
            session_ceiling: 3,
            build_full: true,
            observed_ms: 82,
        };
        let mut first = page(A, &[QUEUE]);
        first.capacity = Some(budget);
        let mut mirror = first;
        mirror.source = PEER;
        let result = fleet(&[A, PEER], &[first, mirror], 100, 20);
        assert_eq!(result.capacity, BTreeMap::from([(budget.budget, Some((budget, 18)))]));
        assert_eq!(result.rows[&("A", "42")].activity, QUEUE.activity);
        let changed = Source { gateway: "one/boot-2", ..A };
        let later = fleet(&[changed], &[first, mirror], 100, 20);
        assert!(later.capacity.is_empty());
        assert!(later.rows.is_empty());
        assert_eq!(later.missing, BTreeSet::from([changed]));
    }

    #[derive(Clone, Copy)]
    struct Case {
        visible: bool,
        mask: Option<u8>,
        duplicated: bool,
        reversed: bool,
    }

    fn cases() -> Vec<Case> {
        let mut choices = Vec::new();
        for visible in [false, true] {
            for mask in (0..16).map(Some).chain([None]) {
                choices.push(Case { visible, mask, duplicated: false, reversed: false });
            }
        }
        choices.push(Case { visible: true, mask: Some(1), duplicated: true, reversed: false });
        choices.push(Case { visible: true, mask: Some(15), duplicated: false, reversed: true });
        choices
    }

    fn items(case: Case, origin: &'static str) -> [Vec<Observation<'static>>; 2] {
        let one = running(Child { gateway: origin, ..ONE });
        let two = running(Child { gateway: origin, ..TWO });
        let mask = case.mask.unwrap_or(0);
        let mut short = Vec::new();
        let mut long = Vec::new();
        if mask & 1 != 0 {
            long.push(one);
        }
        if mask & 2 != 0 {
            long.push(two);
        }
        if mask & 4 != 0 {
            short.push(Observation { work: "b/42", ..one });
        }
        if mask & 8 != 0 {
            short.push(Observation { work: "43", deadline_ms: Some(9), ..QUEUE });
        }
        if case.duplicated {
            long.push(one);
        }
        if case.reversed {
            short.reverse();
            long.reverse();
        }
        [short, long]
    }

    fn check_group(pair: [Case; 2], extra: u8) {
        let origin = if pair[0].visible { "one" } else { "two" };
        let batches = pair.map(|case| items(case, origin));
        let mut scope = Vec::new();
        let mut peers = Vec::new();
        for (i, gateway) in ["one", "two"].into_iter().enumerate() {
            for (j, project) in ["a", "a/b"].into_iter().enumerate() {
                let source = Source { gateway, project };
                if pair[i].visible {
                    scope.push(source);
                }
                if pair[i].mask.is_some() {
                    peers.push(page(source, &batches[i][j]));
                }
            }
        }
        let third = Source { project: "third", gateway: "three" };
        if extra >= 3 {
            scope.push(third);
        }
        if extra == 2 || extra == 4 {
            peers.push(page(third, &[]));
        }

        let result = fleet(&scope, &peers, 100, 20);
        // The oracle asks four membership questions. No grouping or source ranking.
        let seen = |bit| pair.iter().any(|case| {
            case.visible && case.mask.is_some_and(|mask| mask & bit != 0)
        });
        let mut keys = Vec::new();
        if seen(8) {
            keys.push(("a", "43"));
            let waiting = &result.rows[&("a", "43")];
            assert!(waiting.children.is_empty());
            assert_eq!(waiting.deadline_ms, Some(9));
        }
        if seen(4) {
            keys.push(("a", "b/42"));
            assert_eq!(result.rows[&("a", "b/42")].children.len(), 1);
        }
        if seen(1) || seen(2) {
            keys.push(("a/b", "42"));
            let children = &result.rows[&("a/b", "42")].children;
            assert_eq!(children.contains_key("c1"), seen(1));
            assert_eq!(children.contains_key("c2"), seen(2));
            assert_eq!(children.len(), usize::from(seen(1)) + usize::from(seen(2)));
        }
        assert_eq!(result.rows.keys().copied().collect::<Vec<_>>(), keys);
        let gaps = pair.map(|case| case.visible && case.mask.is_none());
        assert_eq!(result.partial, gaps.contains(&true) || extra == 3);
        assert_eq!(result.missing.contains(&third), extra == 3);
        for (i, gateway) in ["one", "two"].into_iter().enumerate() {
            for project in ["a", "a/b"] {
                assert_eq!(result.missing.contains(&Source { project, gateway }), gaps[i]);
            }
        }
        let covered = pair.iter().any(|case| case.visible) && !gaps.contains(&true);
        assert_eq!(result.empty.contains("a"), covered && !seen(4) && !seen(8));
        assert_eq!(result.empty.contains("a/b"), covered && !seen(1) && !seen(2));
        assert_eq!(result.empty.contains("third"), extra == 4);
        peers.reverse();
        scope.reverse();
        assert_eq!(result, fleet(&scope, &peers, 100, 20));
    }

    #[test]
    fn all_6480_peer_groups_match_membership_deadlines_and_gaps_in_either_order() {
        let choices = cases();
        let mut checked = 0;
        for &left in &choices {
            for &right in &choices {
                for extra in 0..5 {
                    check_group([left, right], extra);
                    checked += 1;
                }
            }
        }
        assert_eq!(checked, 6480);
    }

    #[test]
    fn losing_contact_preserves_dated_claims_but_revocation_removes_all_source_evidence() {
        let newest = Claim { generation: "18446744073709551615", owner: Some("old holder") };
        let offline = [Observation {
            activity: Activity::Pending,
            claim: Some((newest, 2)),
            ..running(ONE)
        }];
        let live = [Observation { claim: Some((CLAIM, 95)), ..running(TWO) }];
        let hidden = PeerSnapshot {
            connected: false,
            observed_ms: 12,
            ..page(A, &offline)
        };
        let peers = [hidden, page(PEER, &live)];
        let result = fleet(&[A, PEER], &peers, 100, 20);
        let row = &result.rows[&("A", "42")];
        assert_eq!(result.missing, BTreeSet::from([A]));
        assert_eq!(row.source.gateway, "two");
        assert_eq!(row.source.age_ms, Some(10));
        assert_eq!(row.claims[&newest].first().unwrap().age_ms, Some(98));
        assert!(!row.claims[&newest].first().unwrap().connected);
        assert_eq!(row.claims[&CLAIM].first().unwrap().age_ms, Some(5));
        assert_eq!(newest.exact_generation(), Some(u64::MAX));
        assert_eq!(fleet(&[PEER], &peers, 100, 20), fleet(&[PEER], &peers[1..], 100, 20));
        assert_eq!(fleet(&[], &peers, 100, 20), Fleet::default());
    }

    #[test]
    fn a_mirror_cannot_reintroduce_a_child_from_an_out_of_scope_gateway() {
        let copied = [running(ONE)];
        let result = fleet(&[PEER, B], &[page(PEER, &copied)], 100, 20);
        let row = &result.rows[&("A", "42")];
        assert!(row.children.is_empty());
        assert!(result.partial);
        assert_eq!(result.missing, BTreeSet::from([B]));
        assert_eq!(row.source.gateway, "two");
    }

    #[test]
    fn old_pages_and_callbacks_without_the_current_project_cannot_change_a_new_view() {
        let previous = [running(ONE)];
        let delayed = PeerSnapshot { observed_ms: 89, ..page(A, &previous) };
        let anonymous = Source { project: "", ..A };
        let complete = page(A, &[]);
        let other = page(B, &[QUEUE]);
        let latest = fleet(&[A, B], &[complete, other], 100, 20);
        let backlog = [delayed, page(anonymous, &previous), complete, other, delayed].repeat(64);
        assert_eq!(fleet(&[A, B], &backlog, 100, 20), latest);
        assert_eq!(fleet(&[B], &backlog, 100, 20), fleet(&[B], &[other], 100, 20));
        assert_eq!(latest.empty, BTreeSet::from(["A"]));
    }

    #[test]
    fn the_last_child_update_keeps_a_confirmed_stop_and_the_earliest_waiting_deadline() {
        let stopped = Child { stop_ack_ms: Some(89), ..ONE };
        let updated = Child { observed_ms: 92, ..ONE };
        let early = [running(stopped), Observation { deadline_ms: Some(120), ..QUEUE }];
        let later = [running(updated), QUEUE];
        let left = page(A, &early);
        let right = page(PEER, &later);
        let result = fleet(&[A, PEER], &[left, right], 100, 20);
        assert_eq!(result, fleet(&[A, PEER], &[right, left], 100, 20));
        let row = &result.rows[&("A", "42")];
        assert_eq!(row.children["c1"], Child { stop_ack_ms: Some(89), ..updated });
        assert_eq!(row.deadline_ms, Some(120));
    }

    #[test]
    fn no_owner_no_report_and_incompatible_reports_stay_distinct_for_the_classifier() {
        let release = Claim { owner: None, ..CLAIM };
        let other = Claim { owner: Some("other"), ..CLAIM };
        let nearby = Claim { generation: "9007199254740992", ..CLAIM };
        let facts = [CLAIM, release, other, nearby].map(|claim| Observation {
            claim: Some((claim, 89)),
            ..QUEUE
        });
        let peers = [page(A, &facts), page(B, &[QUEUE])];
        let result = fleet(&[A, B], &peers, 100, 20);
        let reports = &result.rows[&("A", "42")].claims;
        assert_eq!(reports.len(), 4);
        assert!(reports.contains_key(&release));
        assert_eq!(nearby.exact_generation(), Some(9_007_199_254_740_992));
        assert_eq!(CLAIM.exact_generation(), Some(9_007_199_254_740_993));
        assert!(result.rows[&("B", "42")].claims.is_empty());
        for generation in ["18446744073709551616", "010", "+1", "-1", "", " 1", "1.0"] {
            let malformed = Claim { generation, ..CLAIM };
            let item = [Observation { claim: Some((malformed, 2)), ..QUEUE }];
            let result = fleet(&[A], &[page(A, &item)], 100, 20);
            assert!(result.partial);
            assert_eq!(malformed.exact_generation(), None);
            assert!(result.rows[&("A", "42")].claims.contains_key(&malformed));
        }
    }

    #[test]
    fn freshness_is_bounded_without_wrapping_or_synthesizing_empty_projects() {
        for (observed_ms, age, fresh) in [
            (80, Some(20), true),
            (79, Some(21), false),
            (0, Some(100), false),
            (u64::MAX, None, false),
        ] {
            let snapshot = PeerSnapshot { observed_ms, ..page(A, &[QUEUE]) };
            let result = fleet(&[A], &[snapshot], 100, 20);
            let source = result.rows[&("A", "42")].source;
            assert_eq!((source.age_ms, source.fresh), (age, fresh));
            assert_eq!(result.partial, !fresh);
            let empty = PeerSnapshot { items: &[], ..snapshot };
            assert_eq!(fleet(&[A], &[empty], 100, 20).empty.contains("A"), fresh);
        }
        let truncated = PeerSnapshot { complete: false, ..page(A, &[]) };
        let view = fleet(&[A], &[truncated], 100, 20);
        assert!(view.partial && view.empty.is_empty());
    }

    #[test]
    fn current_progress_wins_without_making_a_disconnected_claimant_the_worker() {
        let pending = [Observation { activity: Activity::Pending, ..QUEUE }];
        let finished = [Observation { activity: Activity::Complete, ..QUEUE }];
        let live = [running(ONE)];
        let running_page = page(A, &live);
        let later_idle = PeerSnapshot { observed_ms: 99, ..page(PEER, &finished) };
        let lost = PeerSnapshot { connected: false, ..running_page };
        let scope = [PEER, A];
        for (first, second, expected) in [
            (running_page, later_idle, Activity::Running),
            (lost, later_idle, Activity::Complete),
            (lost, page(PEER, &pending), Activity::Pending),
        ] {
            let result = fleet(&scope, &[first, second], 100, 20);
            assert_eq!(result, fleet(&scope, &[second, first], 100, 20));
            let row = &result.rows[&("A", "42")];
            assert_eq!(row.activity, expected);
            assert_eq!(row.claims[&CLAIM].first().unwrap().gateway, A.gateway);
        }
    }

    #[test]
    fn incompatible_or_stale_capacity_is_unknown_in_both_orders() {
        let sample = Capacity {
            budget: "same",
            session_ceiling: 6,
            build_full: true,
            observed_ms: 89,
        };
        let first = PeerSnapshot { capacity: Some(sample), ..page(A, &[QUEUE]) };
        for other in [
            Capacity { session_ceiling: 2, ..sample },
            Capacity { observed_ms: 0, ..sample },
            Capacity { observed_ms: 101, ..sample },
        ] {
            let second = PeerSnapshot { capacity: Some(other), ..page(PEER, &[QUEUE]) };
            let result = fleet(&[A, PEER], &[first, second], 100, 20);
            assert_eq!(result, fleet(&[A, PEER], &[second, first], 100, 20));
            assert!(result.partial);
            assert_eq!(result.capacity, BTreeMap::from([("same", None)]));
        }
    }

    #[test]
    fn blank_source_work_attempt_or_budget_cannot_create_a_named_entity() {
        let loose = Source { gateway: " ", ..A };
        let budget = Capacity {
            budget: "",
            session_ceiling: 1,
            build_full: false,
            observed_ms: 90,
        };
        let invalid = [
            Observation { work: "", ..QUEUE },
            running(Child { attempt: " ", ..ONE }),
        ];
        let peer = PeerSnapshot { capacity: Some(budget), ..page(A, &invalid) };
        let result = fleet(&[loose, A], &[peer, page(loose, &[QUEUE])], 100, 20);
        assert!(result.partial);
        assert!(result.missing.is_empty());
        assert!(result.rows[&("A", "42")].children.is_empty());
        assert_eq!(result.rows.len(), 1);
        assert!(result.capacity.is_empty());
    }
}
