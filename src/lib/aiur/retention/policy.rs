use std::{
    collections::{HashMap, HashSet},
    env, fs,
    process::ExitCode,
};

#[derive(Debug)]
struct Workspace {
    path: String,
    repository: String,
    state: String,
    closed_at: Option<i64>,
    modified_at: i64,
    bytes: u64,
    labels: Vec<String>,
}

fn decode_hex(value: &str) -> Result<String, String> {
    if value.len() % 2 != 0 {
        return Err("odd-length hex field".into());
    }
    let bytes = (0..value.len())
        .step_by(2)
        .map(|index| {
            u8::from_str_radix(&value[index..index + 2], 16).map_err(|_| "invalid hex field")
        })
        .collect::<Result<Vec<_>, _>>()?;
    String::from_utf8(bytes).map_err(|_| "field is not UTF-8".into())
}

fn parse(input: &str) -> Result<(i64, i64, usize, Vec<Workspace>), String> {
    let mut lines = input.lines();
    let header = lines
        .next()
        .ok_or("missing policy header")?
        .split('\t')
        .collect::<Vec<_>>();
    if header.len() != 4 || header[0] != "P" {
        return Err("invalid policy header".into());
    }
    let now = header[1].parse().map_err(|_| "invalid current timestamp")?;
    let days = header[2]
        .parse::<i64>()
        .map_err(|_| "invalid retention days")?;
    let newest = header[3]
        .parse::<usize>()
        .map_err(|_| "invalid newest count")?;
    if days < 0 {
        return Err("retention days must not be negative".into());
    }

    let workspaces = lines
        .map(|line| {
            let fields = line.split('\t').collect::<Vec<_>>();
            if fields.len() != 8 || fields[0] != "W" {
                return Err("invalid workspace row".into());
            }
            let closed_at = if fields[4] == "-" {
                None
            } else {
                Some(fields[4].parse().map_err(|_| "invalid closure timestamp")?)
            };
            let labels = if fields[7].is_empty() {
                Vec::new()
            } else {
                fields[7]
                    .split(',')
                    .map(decode_hex)
                    .collect::<Result<Vec<_>, _>>()?
            };
            Ok(Workspace {
                path: fields[1].to_owned(),
                repository: decode_hex(fields[2])?,
                state: decode_hex(fields[3])?.to_lowercase().replace(' ', "-"),
                closed_at,
                modified_at: fields[5]
                    .parse()
                    .map_err(|_| "invalid modification timestamp")?,
                bytes: fields[6].parse().map_err(|_| "invalid workspace size")?,
                labels,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    Ok((now, days, newest, workspaces))
}

fn protected(labels: &[String]) -> bool {
    labels
        .iter()
        .map(|label| label.to_lowercase())
        .any(|label| {
            matches!(
                label.as_str(),
                "keep" | "paused" | "parked" | "agent:paused" | "agent:parked" | "nuc:parked"
            ) || [":keep", ":paused", ":parked"]
                .iter()
                .any(|suffix| label.ends_with(suffix))
        })
}

fn candidates(
    now: i64,
    days: i64,
    newest_count: usize,
    workspaces: &[Workspace],
) -> Vec<&Workspace> {
    let cutoff = now.saturating_sub(days.saturating_mul(86_400));
    let mut grouped: HashMap<&str, Vec<&Workspace>> = HashMap::new();
    for workspace in workspaces {
        grouped
            .entry(&workspace.repository)
            .or_default()
            .push(workspace);
    }
    let newest: HashSet<&str> = grouped
        .values_mut()
        .flat_map(|rows| {
            rows.sort_by(|left, right| {
                right
                    .modified_at
                    .cmp(&left.modified_at)
                    .then_with(|| left.path.cmp(&right.path))
            });
            rows.iter()
                .take(newest_count)
                .map(|row| row.path.as_str())
                .collect::<Vec<_>>()
        })
        .collect();

    workspaces
        .iter()
        .filter(|workspace| {
            matches!(workspace.state.as_str(), "closed" | "done")
                && workspace.closed_at.is_some_and(|closed| closed <= cutoff)
                && !protected(&workspace.labels)
                && !newest.contains(workspace.path.as_str())
        })
        .collect()
}

fn execute(path: &str) -> Result<(), String> {
    let input = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let (now, days, newest_count, workspaces) = parse(&input)?;
    for workspace in candidates(now, days, newest_count, &workspaces) {
        println!(
            "C\t{}\t{}\t{}",
            workspace.path,
            encode_hex(&workspace.repository),
            workspace.bytes
        );
    }
    Ok(())
}

fn encode_hex(value: &str) -> String {
    value
        .as_bytes()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn main() -> ExitCode {
    let args = env::args().skip(1).collect::<Vec<_>>();
    match args.as_slice() {
        [input] => match execute(input) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("retention policy: {error}");
                ExitCode::FAILURE
            }
        },
        _ => {
            eprintln!("usage: retention-policy <input-file>");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{candidates, Workspace};

    fn row(
        path: &str,
        state: &str,
        closed_at: Option<i64>,
        modified_at: i64,
        labels: &[&str],
    ) -> Workspace {
        Workspace {
            path: path.into(),
            repository: "repo".into(),
            state: state.into(),
            closed_at,
            modified_at,
            bytes: 1,
            labels: labels.iter().map(|label| (*label).into()).collect(),
        }
    }

    #[test]
    fn selects_only_old_closed_unprotected_non_newest_workspaces() {
        let workspaces = vec![
            row("old", "closed", Some(10), 10, &[]),
            row("open", "open", Some(10), 1, &[]),
            row("recent", "done", Some(50_000), 2, &[]),
            row("paused", "closed", Some(10), 3, &["agent:paused"]),
            row("newest", "done", Some(10), 100, &[]),
        ];

        let selected = candidates(100_000, 1, 1, &workspaces);
        assert_eq!(
            selected
                .iter()
                .map(|workspace| workspace.path.as_str())
                .collect::<Vec<_>>(),
            ["old"]
        );
    }

    #[test]
    fn newest_protection_is_per_repository() {
        let mut second_repo = row("repo-b-old", "closed", Some(10), 10, &[]);
        second_repo.repository = "repo-b".into();
        let mut repo_b_new = row("repo-b-new", "open", None, 50_000, &[]);
        repo_b_new.repository = "repo-b".into();
        let workspaces = vec![
            row("repo-a-old", "closed", Some(10), 10, &[]),
            row("repo-a-new", "open", None, 50_000, &[]),
            second_repo,
            repo_b_new,
        ];
        assert_eq!(
            candidates(100_000, 1, 1, &workspaces)
                .iter()
                .map(|row| row.path.as_str())
                .collect::<Vec<_>>(),
            ["repo-a-old", "repo-b-old"]
        );
    }
}
