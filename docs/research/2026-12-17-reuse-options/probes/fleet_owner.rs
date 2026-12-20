// Offline research only. Include the actual V0 file without copying its logic.
include!(concat!(env!("AIUR_ROOT"), "/src/lib/aiur/gateway/reconcile_policy.rs"));

fn report(host: &'static str, epoch: u64) -> Candidate<'static> {
    Candidate {
        index: 0,
        gateway: host,
        online: true,
        active: true,
        observed: 0,
        ownership: Some((epoch, host)),
    }
}

#[kani::proof]
#[kani::unwind(4)]
fn two_claims() {
    let a: u64 = kani::any();
    let b: u64 = kani::any();
    let reports = [report("a", a), report("b", b)];
    let expected = if a > b { Some("a") } else if b > a { Some("b") } else { None };
    assert_eq!(owner_at_latest_epoch(&reports), expected);
    assert_eq!(owner_at_latest_epoch(&[reports[1], reports[0]]), expected);
}

// Deliberately false. Equal-generation disagreements must not choose an owner.
#[kani::proof]
#[kani::unwind(4)]
fn false_always_has_owner() {
    let a: u64 = kani::any();
    let b: u64 = kani::any();
    assert!(owner_at_latest_epoch(&[report("a", a), report("b", b)]).is_some());
}
