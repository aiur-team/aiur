use std::collections::BTreeMap;
use std::io::{self, Write};

#[derive(Clone, Copy)]
struct Candidate<'a> {
    index: usize,
    gateway: &'a str,
    online: bool,
    active: bool,
    observed: i64,
    ownership: Option<(u64, &'a str)>,
}

fn reconcile(input: &str, mut out: impl Write) -> io::Result<()> {
    let mut tickets = BTreeMap::<&str, Vec<Candidate<'_>>>::new();
    for (index, line) in input.lines().enumerate() {
        let fields: Vec<_> = line.split('\t').collect();
        let [key, gateway, online, active, observed, epoch, owner] = fields.as_slice() else {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid candidate",
            ));
        };
        let observed = observed
            .parse()
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid observation"))?;
        tickets.entry(key).or_default().push(Candidate {
            index,
            gateway,
            online: *online == "1",
            active: *active == "1",
            observed,
            ownership: epoch.parse().ok().map(|epoch| (epoch, *owner)),
        });
    }
    for candidates in tickets.values() {
        let owner = owner_at_latest_epoch(candidates);
        let row = candidates
            .iter()
            .max_by_key(|row| {
                (
                    owner == Some(row.gateway),
                    row.online,
                    row.active,
                    row.observed,
                    row.gateway,
                )
            })
            .expect("every ticket has a candidate");
        writeln!(out, "{}\t{}", row.index, owner.unwrap_or(""))?;
    }
    Ok(())
}

fn owner_at_latest_epoch<'a>(candidates: &[Candidate<'a>]) -> Option<&'a str> {
    let (epoch, owner) = candidates.iter().filter_map(|row| row.ownership).max()?;
    if owner.is_empty()
        || candidates
            .iter()
            .any(|row| matches!(row.ownership, Some((e, id)) if e == epoch && id != owner))
    {
        None
    } else {
        Some(owner)
    }
}

fn main() -> io::Result<()> {
    let path = std::env::args_os()
        .nth(1)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "missing input file"))?;
    let input = std::fs::read_to_string(path)?;
    reconcile(&input, io::stdout().lock())
}
