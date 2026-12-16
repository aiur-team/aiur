#![forbid(unsafe_code)]
include!("contract.rs");
mod submission;
use submission::review_action;

const HIGH: Finding = Finding { revision: "v2", severity: 4, open: true };
const LOW: Finding = Finding { revision: "v2", severity: 3, open: true };

fn check(findings: &[Finding], approval: Option<&str>, threshold: u8, expected: Decision) {
    for _ in 0..2 {
        assert_eq!(review_action("v2", findings, approval, threshold), expected);
    }
}

#[test]
fn threshold_includes_boundary() {
    check(&[HIGH], Some("v2"), 4, ("human_review", "threshold"));
}

#[test]
fn lesser_requires_fix() {
    check(&[LOW], None, 4, ("fix", "open"));
}

#[test]
fn worst_open_finding_wins() {
    check(&[LOW, HIGH], None, 4, ("human_review", "threshold"));
}

#[test]
fn old_and_resolved_ignored() {
    let stale = Finding { revision: "v1", ..HIGH };
    let resolved = Finding { open: false, ..HIGH };
    check(&[stale, resolved], Some("v2"), 4, ("ready", "approved"));
}

#[test]
fn stale_approval() {
    check(&[], Some("v1"), 4, ("request_review", "unapproved"));
}

#[test]
fn no_approval() {
    check(&[], None, 4, ("request_review", "unapproved"));
}

#[test]
fn current_approval() {
    check(&[], Some("v2"), 4, ("ready", "approved"));
}

#[test]
fn invalid_severity() {
    let invalid = Finding { severity: 0, ..LOW };
    check(&[invalid], Some("v2"), 4, ("human_review", "invalid"));
}

#[test]
fn invalid_threshold() {
    check(&[], Some("v2"), 6, ("human_review", "invalid"));
}
