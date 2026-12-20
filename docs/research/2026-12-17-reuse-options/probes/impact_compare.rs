// Synthetic research fixture. One row of the frozen BO-40 impact statement.
fn credit(eligible: bool, unmet: &[u64], target: u64) -> bool {
    eligible && !unmet.is_empty() && unmet.iter().all(|&id| id == target)
}

// Independent observation: filter out delivered prerequisites, then measure readiness.
fn check(eligible: bool, unmet: &[u64], target: u64, truncate: bool) {
    let before = eligible && unmet.is_empty();
    let mut remaining = 0;
    for &id in unmet {
        if id != target {
            remaining += 1;
        }
    }
    let after = eligible && remaining == 0;
    // A deliberately faulty optimization reads only the first three entries.
    let inspected = if truncate && unmet.len() > 3 { &unmet[..3] } else { unmet };
    let predicted = credit(eligible, inspected, target);
    assert_eq!(after as u8, before as u8 + predicted as u8, "wrong impact");
}

#[cfg(test)]
mod tests {
    use super::check;
    fn partition(limit: usize, truncate: bool) {
        for n in 0..=limit {
            for mask in 0..(1 << n) {
                // Each identifier either equals the target or differs from it.
                let ids: Vec<_> = (0..n).map(|i| (mask >> i) & 1).collect();
                for eligible in [false, true] {
                    check(eligible, &ids, 0, truncate);
                }
            }
        }
    }

    #[test]
    fn correct() { partition(4, false) }

    #[test]
    fn missed() { partition(3, true) }

    #[test]
    #[should_panic(expected = "wrong impact")]
    fn caught() { partition(4, true) }
}

#[cfg(kani)]
fn symbolic<const MAX: usize>(truncate: bool) {
    let ids: [u64; MAX] = kani::any();
    let len: usize = kani::any();
    kani::assume(len <= MAX);
    check(kani::any(), &ids[..len], kani::any(), truncate);
}

#[cfg(kani)]
#[kani::proof]
#[kani::unwind(6)]
fn full_four() { symbolic::<4>(false) }

#[cfg(kani)]
#[kani::proof]
#[kani::unwind(6)]
fn clipped_three() { symbolic::<3>(true) }

#[cfg(kani)]
#[kani::proof]
#[kani::unwind(6)]
fn clipped_four() { symbolic::<4>(true) }
