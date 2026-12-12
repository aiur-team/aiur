//! Map remote running tickets to this gateway's queue sets.

use std::collections::{BTreeMap, BTreeSet};
use std::env;
use std::process::ExitCode;

fn identifier(value: &str) -> bool {
    !value.is_empty()
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

fn ticket(value: &str) -> bool {
    let digits = value.strip_prefix("pr-").unwrap_or(value);
    !digits.is_empty() && !digits.starts_with('0') && digits.bytes().all(|c| c.is_ascii_digit())
}

fn policy(args: &[String]) -> Option<String> {
    let mut members = BTreeMap::new();
    let mut peers = BTreeSet::new();
    for arg in args {
        let fields: Vec<_> = arg.split(':').collect();
        match fields.as_slice() {
            ["m", ticket, group] if self::ticket(ticket) && identifier(group) => {
                if members.insert(*ticket, *group).is_some() {
                    return None;
                }
            }
            ["p", peer, ticket] if identifier(peer) && self::ticket(ticket) => {
                peers.insert((*peer, *ticket));
            }
            _ => return None,
        }
    }

    let mut totals = BTreeMap::new();
    for (peer, ticket) in peers {
        let group = members.get(ticket).copied().unwrap_or("unlisted");
        *totals.entry((peer, group)).or_insert(0_u64) += 1;
    }
    Some(
        totals
            .into_iter()
            .map(|((peer, group), count)| format!("{peer}\t{group}\t{count}\n"))
            .collect(),
    )
}

fn main() -> ExitCode {
    match policy(&env::args().skip(1).collect::<Vec<_>>()) {
        Some(result) => {
            print!("{result}");
            ExitCode::SUCCESS
        }
        None => ExitCode::FAILURE,
    }
}

#[cfg(test)]
mod tests {
    use super::policy;

    #[test]
    fn maps_peer_tickets_using_local_queue_membership() {
        let args = [
            "m:1:q-a", "m:2:q-b", "p:0:1", "p:0:1", "p:1:2", "p:1:3", "p:1:pr-4",
        ]
        .map(str::to_owned);
        assert_eq!(
            policy(&args).unwrap(),
            "0\tq-a\t1\n1\tq-b\t1\n1\tunlisted\t2\n"
        );
    }

    #[test]
    fn rejects_malformed_members_and_tickets() {
        for args in [["m:1:q/a"], ["m::q-a"], ["p:0:x"], ["p:0:2:extra"]] {
            assert!(policy(&args.map(str::to_owned)).is_none());
        }
    }
}
