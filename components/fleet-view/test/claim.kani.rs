// From the repository root with Kani 0.68 installed:
// AIUR_ROOT="$PWD" bash components/verify/tools/native.bash rust components/fleet-view/test/claim.kani.rs two_reports
// Two exact u64 generations, with each report absent, released or held by X or Y.
// The ordinary Rust suite checks text parsing, evidence sets and longer histories.
include!(concat!(env!("AIUR_ROOT"), "/components/fleet-view/src/claim.rs"));

fn observe(prior: Option<Highest<'static>>, generation: u64, kind: u8) -> Option<Highest<'static>> {
    let holder = match kind {
        0 => return prior,
        1 => None,
        2 => Some("X"),
        _ => Some("Y"),
    };
    Some(Highest::include(prior, generation, holder))
}

fn check(result: Option<Highest<'static>>, expected: u8, generation: u64) {
    if expected == 0 {
        assert!(result.is_none());
        return;
    }
    let top = result.unwrap();
    assert!(top.generation == generation);
    assert!(top.conflict == (expected == 4));
    match expected {
        1 => { assert!(top.owner.is_none()); }
        2 => { assert!(top.owner == Some("X")); }
        3 => { assert!(top.owner == Some("Y")); }
        _ => {}
    }
}

#[kani::proof]
#[kani::unwind(4)]
fn two_reports() {
    let a: u64 = kani::any();
    let b: u64 = kani::any();
    let left: u8 = kani::any();
    let right: u8 = kani::any();
    kani::assume(left <= 3 && right <= 3);
    let (expected, at) = if left == 0 {
        (right, b)
    } else if right == 0 || a > b {
        (left, a)
    } else if b > a || left == right {
        (right, b)
    } else {
        (4, a)
    };
    check(observe(observe(None, a, left), b, right), expected, at);
    check(observe(observe(None, b, right), a, left), expected, at);
}
