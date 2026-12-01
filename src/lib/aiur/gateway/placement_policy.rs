use std::{cmp::Reverse, env, process::ExitCode};

struct Candidate<'a> {
    priority: u64,
    slots: u64,
    capabilities: Vec<&'a str>,
}

impl<'a> Candidate<'a> {
    fn parse(row: &'a str) -> Option<Self> {
        let mut fields = row.split(',');
        let priority = match fields.next()? {
            "" => u64::MAX,
            priority => priority.parse().ok()?,
        };
        Some(Self {
            priority,
            slots: fields.next()?.parse().ok()?,
            capabilities: fields.collect(),
        })
    }

    fn meets(&self, requirements: &[String]) -> bool {
        requirements
            .iter()
            .all(|requirement| self.capabilities.contains(&requirement.as_str()))
    }
}

fn decide(args: &[String]) -> Option<String> {
    let (mode, inputs) = args.split_first()?;
    let separator = inputs.iter().position(|arg| arg == "--")?;
    let (requirements, rows) = inputs.split_at(separator);
    let candidates: Vec<_> = rows[1..]
        .iter()
        .map(|row| Candidate::parse(row))
        .collect::<Option<_>>()?;

    match mode.as_str() {
        "check" => Some(if candidates.first()?.meets(requirements) {
            "local".into()
        } else {
            "none".into()
        }),
        "rank" => {
            let eligible: Vec<_> = candidates
                .iter()
                .enumerate()
                .filter(|(_, candidate)| candidate.slots > 0 && candidate.meets(requirements))
                .collect();
            let winner = eligible.iter().min_by_key(|(index, candidate)| {
                (candidate.priority, Reverse(candidate.slots), *index)
            });
            Some(match winner {
                Some((index, _)) => format!("{index} {}", eligible.len()),
                None => "none".into(),
            })
        }
        _ => None,
    }
}

fn main() -> ExitCode {
    match decide(&env::args().skip(1).collect::<Vec<_>>()) {
        Some(result) => {
            println!("{result}");
            ExitCode::SUCCESS
        }
        None => ExitCode::FAILURE,
    }
}
