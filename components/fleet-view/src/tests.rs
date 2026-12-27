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
fn only_disagreement_at_the_newest_usable_time_hides_a_shared_capacity() {
    let sample = Capacity {
        budget: "same",
        session_ceiling: 6,
        build_full: true,
        observed_ms: 89,
    };
    let first = PeerSnapshot { capacity: Some(sample), ..page(A, &[QUEUE]) };
    for other in [
        Capacity { session_ceiling: 2, ..sample },
        Capacity { observed_ms: 88, ..sample },
        Capacity { observed_ms: 0, ..sample },
        Capacity { observed_ms: 101, ..sample },
    ] {
        let second = PeerSnapshot { capacity: Some(other), ..page(PEER, &[QUEUE]) };
        let result = fleet(&[A, PEER], &[first, second], 100, 20);
        assert_eq!(result, fleet(&[A, PEER], &[second, first], 100, 20));
        if other.observed_ms == sample.observed_ms {
            assert!(result.partial);
            assert_eq!(result.capacity["same"], None);
        } else {
            assert_eq!(result.capacity["same"], Some((sample, 11)));
            assert!(!result.partial);
        }
        let newest = Capacity { observed_ms: 90, ..sample };
        let third = PeerSnapshot { capacity: Some(newest), ..page(B, &[]) };
        for pages in [[first, second, third], [third, second, first], [second, third, first]] {
            let view = fleet(&[A, PEER, B], &pages, 100, 20);
            assert_eq!(view.capacity["same"], Some((newest, 10)));
            assert!(!view.partial);
        }
    }
    let lost = PeerSnapshot { connected: false, capacity: Some(sample), ..page(PEER, &[]) };
    for pages in [[lost, first], [first, lost]] {
        let view = fleet(&[A, PEER], &pages, 100, 20);
        assert!(view.partial);
        assert_eq!(view.capacity["same"], Some((sample, 11)));
    }
}

#[test]
fn an_unusable_peer_cannot_establish_an_empty_project() {
    let bad = Source { gateway: " ", ..A };
    for scope in [[bad, A, B], [A, B, bad]] {
        let view = fleet(&scope, &[page(A, &[]), page(B, &[])], 100, 20);
        assert!(view.partial);
        assert_eq!(view.empty, BTreeSet::from(["B"]));
    }
}

#[test]
fn conflicting_child_owners_cannot_claim_each_others_stop() {
    let a = [running(Child { stop_ack_ms: Some(88), ..ONE })];
    for observed_ms in [80, 88, 96] {
        let b = [running(Child { gateway: "two", observed_ms, ..ONE })];
        let first = page(A, &a);
        let second = page(PEER, &b);
        let view = fleet(&[A, PEER], &[first, second, first], 100, 20);
        assert_eq!(view, fleet(&[A, PEER], &[second, first], 100, 20));
        assert!(view.partial);
        assert!(!view.rows[&("A", "42")].children.contains_key("c1"));
        assert_eq!(view.rows[&("A", "42")].conflicting_children, BTreeSet::from(["c1"]));
    }
}

#[test]
fn a_future_report_does_not_replace_current_evidence() {
    let items = [running(ONE)];
    let page_a = page(A, &items);
    let later = PeerSnapshot { observed_ms: 101, ..page(A, &[]) };
    let bad = [running(Child { observed_ms: 101, stop_ack_ms: Some(101), ..ONE })];
    let page_b = page(PEER, &bad);
    for pages in [[page_a, page_b, later], [later, page_b, page_a]] {
        let view = fleet(&[A, PEER], &pages, 100, 20);
        assert!(view.partial);
        assert_eq!(view.rows[&("A", "42")].children["c1"], ONE);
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

#[test]
fn claim_status_never_selects_the_progress_source_as_owner() {
    let x = Claim { generation: "5", owner: Some("X") };
    let y = Claim { owner: Some("Y"), ..x };
    let released = Claim { generation: "6", owner: None };
    let tied = Claim { generation: "5", owner: None };
    assert_eq!(classify_claim([]), ClaimStatus::Unknown { partial: false });
    assert_eq!(classify_claim([x, y]), ClaimStatus::Conflict {
        generation: 5, identities: BTreeSet::from([x.owner, y.owner]),
    });
    assert_eq!(classify_claim([x, y]), classify_claim([y, x, y]));
    assert_eq!(classify_claim([y, tied, x]), ClaimStatus::Conflict {
        generation: 5, identities: BTreeSet::from([x.owner, y.owner, None]),
    });
    assert_eq!(classify_claim([x, y, released]), ClaimStatus::Released { generation: 6 });
    let peer = [Observation { claim: Some((released, 5)), ..QUEUE }];
    let ours = [Observation { claim: Some((x, 90)), activity: Activity::Running, ..QUEUE }];
    let view = fleet(&[A, PEER], &[page(A, &ours), page(PEER, &peer)], 100, 20);
    let row = &view.rows[&("A", "42")];
    assert_eq!(row.source.gateway, A.gateway);
    assert_eq!(classify_claim(row.claims.keys().copied()), ClaimStatus::Released { generation: 6 });
}

#[test]
fn a_malformed_claim_cannot_be_ignored_even_beside_the_largest_epoch() {
    let high = Claim { generation: "18446744073709551615", owner: Some("last") };
    assert_eq!(classify_claim([high, high]), ClaimStatus::Reported { generation: u64::MAX, owner: "last" });
    for generation in ["", "-1", "+0", "0 ", "00", "18446744073709551616"] {
        let bad = Claim { generation, owner: None };
        for rows in [[high, bad], [bad, high]] {
            assert_eq!(classify_claim(rows), ClaimStatus::Unknown { partial: true });
        }
    }
}

#[test]
fn a_blank_holder_counts_as_malformed_evidence_even_beside_a_release() {
    let released = Claim { generation: "18446744073709551615", owner: None };
    for owner in ["", "  ", "\t", "\u{2003}"] {
        let bad = Claim { generation: "5", owner: Some(owner) };
        for other in [bad, CLAIM, released] {
            for input in [[bad, other], [other, bad]] {
                assert_eq!(classify_claim(input), ClaimStatus::Unknown { partial: true });
            }
        }
        let observations = [Observation { claim: Some((bad, 90)), ..QUEUE }];
        let view = fleet(&[A], &[page(A, &observations)], 100, 20);
        assert!(view.partial);
        assert!(view.rows[&("A", "42")].claims.contains_key(&bad));
    }
}

#[test]
fn all_2955_small_histories_match_the_independently_ranked_bo_39_domain() {
    let ranks = ["9", "10", "9007199254740992", "9007199254740993"];
    let mut options = Vec::new();
    for generation in ranks {
        for owner in [Some("X"), Some("Y"), None] {
            options.push(Claim { generation, owner });
        }
    }
    for generation in ["18446744073709551616", "010"] {
        options.push(Claim { generation, owner: Some("X") });
    }
    let mut checked = 0;
    for len in 0..=3 {
        for mut digits in 0..options.len().pow(len) {
            let mut input = Vec::new();
            for _ in 0..len {
                input.push(options[digits % options.len()]);
                digits /= options.len();
            }
            let actual = classify_claim(input.iter().copied());
            let partial = input.iter().any(|c| !ranks.contains(&c.generation));
            if input.is_empty() || partial {
                assert_eq!(actual, ClaimStatus::Unknown { partial });
            } else {
                let top = ranks.into_iter().rev().find(|&g| input.iter().any(|c| c.generation == g)).unwrap();
                let identities: BTreeSet<_> = input.iter().filter(|c| c.generation == top).map(|c| c.owner).collect();
                let generation = top.parse().unwrap();
                let expected = match (identities.len(), identities.first().copied()) {
                    (1, Some(Some(owner))) => ClaimStatus::Reported { generation, owner },
                    (1, Some(None)) => ClaimStatus::Released { generation },
                    _ => ClaimStatus::Conflict { generation, identities },
                };
                assert_eq!(actual, expected);
            }
            checked += 1;
        }
    }
    assert_eq!(checked, 2955);
}
