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
    if fields.len() != 6 || fields[0] != "G" { return Err("invalid cleanup gate header".into()); }
    let result = cleanup_decision(fields[1], fields[2], fields[3], fields[4], fields[5]);
    println!("G\t{result}");
    Ok(())
}

fn cleanup_decision(current_generation: &str, known_generation: &str, tracker: &str, code_host_available: &str, pull_request: &str) -> &'static str {
    if current_generation == "?" { return "unavailable"; }
    if current_generation != "-" && current_generation != known_generation { return "live_lease"; }
    // The in-memory tracker has no external issues or linked pull requests.
    // Keep its local cleanup behavior while still requiring PR state for
    // trackers that can own code-host workspaces (including Linear).
    if tracker == "memory" { return "ok"; }
    if tracker != "github" || code_host_available != "1" { return "unavailable"; }
    match pull_request {
        "ok_empty" => "ok",
        "ok_nonempty" => "open_pull_request",
        _ => "unavailable",
    }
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
    use super::cleanup_decision;

    #[test]
    fn same_lease_generation_and_no_open_pull_request_allow_cleanup() {
        assert_eq!(cleanup_decision("generation-a", "generation-a", "github", "1", "ok_empty"), "ok");
    }

    #[test]
    fn changed_generation_and_open_pull_request_skip_cleanup() {
        assert_eq!(cleanup_decision("generation-b", "generation-a", "github", "1", "ok_empty"), "live_lease");
        assert_eq!(cleanup_decision("-", "-", "github", "1", "ok_nonempty"), "open_pull_request");
    }

    #[test]
    fn unavailable_tracker_code_host_or_fetch_fails_closed() {
        assert_eq!(cleanup_decision("-", "-", "linear", "1", "not_fetched"), "unavailable");
        assert_eq!(cleanup_decision("-", "-", "github", "0", "not_fetched"), "unavailable");
        assert_eq!(cleanup_decision("-", "-", "github", "1", "error"), "unavailable");
        assert_eq!(cleanup_decision("?", "generation-a", "github", "1", "ok_empty"), "unavailable");
    }

    #[test]
    fn memory_tracker_has_no_external_pull_request_state_to_fetch() {
        assert_eq!(cleanup_decision("-", "-", "memory", "0", "not_fetched"), "ok");
        assert_eq!(cleanup_decision("new-generation", "old-generation", "memory", "0", "not_fetched"), "live_lease");
    }
}
