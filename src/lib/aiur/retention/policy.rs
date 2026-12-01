use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
    process::ExitCode,
    time::UNIX_EPOCH,
};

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

fn execute(path: &str) -> Result<(), String> {
    let input = fs::read_to_string(path).map_err(|error| error.to_string())?;
    if input.starts_with("A\t") {
        return execute_auxiliary(&input);
    }
    if input.starts_with("S\t") {
        return execute_auxiliary_safety(&input);
    }
    if input.starts_with("G\t") {
        return execute_cleanup_gate(&input);
    }
    Err("invalid retention policy mode".into())
}

fn execute_cleanup_gate(input: &str) -> Result<(), String> {
    let fields = input.lines().next().ok_or("missing cleanup gate header")?.split('\t').collect::<Vec<_>>();
    if fields.len() != 5 || fields[0] != "G" { return Err("invalid cleanup gate header".into()); }
    let result = if fields[1] == "live" {
        "live_lease"
    } else if fields[2] == "memory" && fields[4] == "none" {
        "ok"
    } else if fields[2] != "github" || fields[3] != "1" {
        "pull_request_state_unavailable"
    } else {
        match fields[4] {
            "none" => "ok",
            "open" => "open_pull_request",
            _ => "pull_request_state_unavailable",
        }
    };
    println!("G\t{result}");
    Ok(())
}

fn execute_auxiliary_safety(input: &str) -> Result<(), String> {
    let fields = input.lines().next().ok_or("missing safety header")?.split('\t').collect::<Vec<_>>();
    if fields.len() != 6 || fields[0] != "S" { return Err("invalid safety header".into()); }
    let rule = fields[1];
    let path = PathBuf::from(decode_hex(fields[2])?);
    let root = PathBuf::from(decode_hex(fields[3])?);
    let current_log_dir = PathBuf::from(decode_hex(fields[4])?);
    let prewarm_enabled = fields[5] == "1";
    let safe = match rule {
        "session_logs" => {
            let current = current_log_dir.strip_prefix(&root).ok().and_then(|relative| relative.components().next()).map(|part| root.join(part));
            contained_real_directory(&path, &root) && current.as_deref() != Some(path.as_path()) && !live_session(&path)
        }
        "prewarm_base" => {
            !prewarm_enabled && path.file_name().is_some_and(|name| name == "latest") &&
                contained_real_directory(&path, &root) && real_directory(path.parent().unwrap_or(Path::new(""))) &&
                real_directory(path.parent().and_then(Path::parent).unwrap_or(Path::new("")))
        }
        _ => false,
    };
    println!("S\t{}", if safe { "1" } else { "0" });
    Ok(())
}

fn contained_real_directory(path: &Path, root: &Path) -> bool {
    if !real_directory(path) { return false; }
    match (fs::canonicalize(path), fs::canonicalize(root)) {
        (Ok(path), Ok(root)) => path != root && path.starts_with(root),
        _ => false,
    }
}

fn execute_auxiliary(input: &str) -> Result<(), String> {
    let fields = input.lines().next().ok_or("missing auxiliary header")?.split('\t').collect::<Vec<_>>();
    if fields.len() != 8 || fields[0] != "A" {
        return Err("invalid auxiliary header".into());
    }
    let now = fields[1].parse::<i64>().map_err(|_| "invalid current timestamp")?;
    let log_days = fields[2].parse::<i64>().map_err(|_| "invalid log retention days")?;
    let prewarm_days = fields[3].parse::<i64>().map_err(|_| "invalid prewarm retention days")?;
    let prewarm_enabled = fields[4] == "1";
    let logs_root = PathBuf::from(decode_hex(fields[5])?);
    let current_log_dir = PathBuf::from(decode_hex(fields[6])?);
    let prewarm_root = PathBuf::from(decode_hex(fields[7])?);
    if log_days < 0 || prewarm_days < 0 {
        return Err("retention days must not be negative".into());
    }

    for candidate in log_candidates(now, log_days, &logs_root, &current_log_dir)? {
        print_auxiliary("session_logs", &candidate);
    }
    if !prewarm_enabled {
        for candidate in prewarm_candidates(now, prewarm_days, &prewarm_root)? {
            print_auxiliary("prewarm_base", &candidate);
        }
    }
    Ok(())
}

fn print_auxiliary(rule: &str, candidate: &(PathBuf, u64)) {
    println!("A\t{}\t{}\t{}", encode_hex(&candidate.0.to_string_lossy()), rule, candidate.1);
}

fn log_candidates(now: i64, days: i64, root: &Path, current_log: &Path) -> Result<Vec<(PathBuf, u64)>, String> {
    if days == 0 || !real_directory(root) { return Ok(Vec::new()); }
    let cutoff = now.saturating_sub(days.saturating_mul(86_400));
    let current_session = current_log.strip_prefix(root).ok().and_then(|relative| relative.components().next()).map(|part| root.join(part));
    let mut candidates = Vec::new();
    for entry in fs::read_dir(root).map_err(|error| error.to_string())? {
        let path = entry.map_err(|error| error.to_string())?.path();
        if !real_directory(&path) || current_session.as_deref() == Some(path.as_path()) || live_session(&path) { continue; }
        if let Some((modified, bytes)) = tree_facts(&path) {
            if modified <= cutoff { candidates.push((path, bytes)); }
        }
    }
    Ok(candidates)
}

fn prewarm_candidates(now: i64, days: i64, root: &Path) -> Result<Vec<(PathBuf, u64)>, String> {
    if days == 0 || !real_directory(root) { return Ok(Vec::new()); }
    let cutoff = now.saturating_sub(days.saturating_mul(86_400));
    let mut candidates = Vec::new();
    for owner in fs::read_dir(root).map_err(|error| error.to_string())? {
        let owner = owner.map_err(|error| error.to_string())?.path();
        if !real_directory(&owner) { continue; }
        for repository in fs::read_dir(&owner).map_err(|error| error.to_string())? {
            let repository = repository.map_err(|error| error.to_string())?.path();
            if !real_directory(&repository) { continue; }
            let latest = repository.join("latest");
            if !real_directory(&latest) { continue; }
            if let Some((modified, bytes)) = tree_facts(&latest) {
                if modified <= cutoff { candidates.push((latest, bytes)); }
            }
        }
    }
    Ok(candidates)
}

fn tree_facts(path: &Path) -> Option<(i64, u64)> {
    let mut newest = 0;
    let mut bytes = 0_u64;
    let mut stack = vec![path.to_path_buf()];
    while let Some(entry) = stack.pop() {
        let metadata = fs::symlink_metadata(&entry).ok()?;
        newest = newest.max(metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs() as i64);
        if metadata.file_type().is_symlink() { continue; }
        if metadata.is_file() { bytes = bytes.saturating_add(metadata.len()); }
        if metadata.is_dir() {
            for child in fs::read_dir(entry).ok()? { stack.push(child.ok()?.path()); }
        }
    }
    Some((newest, bytes))
}

fn real_directory(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_dir())
}

fn live_session(path: &Path) -> bool {
    let owner = fs::read_to_string(path.join(".aiur-owner"));
    let Ok(owner) = owner else { return false; };
    let Some(pid) = owner.lines().nth(1).filter(|pid| !pid.is_empty()) else { return false; };
    if !pid.bytes().all(|byte| byte.is_ascii_digit()) { return false; }
    Command::new("kill").args(["-0", pid]).status().is_ok_and(|status| status.success())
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
