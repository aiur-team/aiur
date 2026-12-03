// Select bounded, fair retries. The BEAM owns request bodies and HTTP tasks.
use std::{
    collections::{BTreeMap, BTreeSet, VecDeque},
    env,
};

const WINDOW_MS: i64 = 5 * 60 * 1_000;
const RETRY_MS: i64 = 15 * 1_000;
const MAX_IN_FLIGHT: usize = 8;

fn main() {
    let mut args = env::args().skip(1);
    let Some(now) = args.next().and_then(|value| value.parse::<i64>().ok()) else {
        std::process::exit(2);
    };
    let mut ready = BTreeMap::<String, VecDeque<u64>>::new();
    let mut busy_peers = BTreeSet::new();
    let mut active = 0;

    for row in args {
        let parts: Vec<_> = row.split(':').collect();
        let [id, peer, received, attempted, busy] = parts.as_slice() else {
            std::process::exit(2);
        };
        let (Ok(id), Ok(received), Ok(attempted)) = (
            id.parse::<u64>(),
            received.parse::<i64>(),
            attempted.parse::<i64>(),
        ) else {
            std::process::exit(2);
        };
        if *busy == "1" {
            active += 1;
            busy_peers.insert((*peer).to_owned());
        } else if now.saturating_sub(received) >= WINDOW_MS {
            println!("expire {id}");
        } else if attempted == 0 || now.saturating_sub(attempted) >= RETRY_MS {
            ready.entry((*peer).to_owned()).or_default().push_back(id);
        }
    }

    ready.retain(|peer, _| !busy_peers.contains(peer.as_str()));

    for _ in 0..MAX_IN_FLIGHT.saturating_sub(active) {
        let Some((id, peer)) = ready
            .iter()
            .filter_map(|(peer, ids)| ids.front().map(|id| (*id, peer.clone())))
            .min()
        else {
            break;
        };
        // One attempted delivery per peer per round leaves other gateways
        // independent of a slow peer and leaves capacity for new arrivals.
        ready.remove(&peer);
        println!("send {id}");
    }
}
