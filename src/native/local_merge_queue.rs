//! Builds, tests, and conditionally lands an exact two-parent Git commit.
use std::env;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn require(condition: bool, message: &str) -> Result<()> {
    if condition {
        Ok(())
    } else {
        Err(message.to_owned().into())
    }
}

fn sha(value: &str) -> bool {
    value.len() == 40 && value.bytes().all(|c| c.is_ascii_hexdigit())
}

fn git_output(repo: &Path, args: &[&str]) -> io::Result<Output> {
    Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["-c", "core.hooksPath=/dev/null", "-c", "credential.helper="])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
}

fn git(repo: &Path, args: &[&str]) -> Result<String> {
    let output = git_output(repo, args)?;
    require(
        output.status.success(),
        &format!(
            "git {} failed: {}",
            args[0],
            String::from_utf8_lossy(&output.stderr)
        ),
    )?;
    Ok(String::from_utf8(output.stdout)?.trim().to_owned())
}

fn fetch(repo: &Path, remote: &str, branch: &str, pr: &str) -> Result<()> {
    require(pr.parse::<u64>().is_ok(), "invalid PR number")?;
    git(repo, &["check-ref-format", branch])?;
    git(
        repo,
        &[
            "fetch",
            "--no-tags",
            "--",
            remote,
            &format!("+{branch}:refs/queue/base"),
            &format!("+refs/pull/{pr}/head:refs/queue/head"),
        ],
    )?;
    Ok(())
}

fn exact_refs(repo: &Path, base: &str, head: &str) -> Result<()> {
    require(sha(base) && sha(head), "invalid candidate identity")?;
    require(
        git(repo, &["rev-parse", "refs/queue/base", "refs/queue/head"])?
            == format!("{base}\n{head}"),
        "base or PR head moved",
    )
}

fn prepare(dir: &Path, remote: &str, branch: &str, pr: &str, base: &str, head: &str) -> Result<()> {
    let repo = dir.join("candidate.git");
    fs::create_dir(&repo)?;
    git(&repo, &["init", "--bare", "--template="])?;
    fetch(&repo, remote, branch, pr)?;
    exact_refs(&repo, base, head)?;
    let tree = git(&repo, &["merge-tree", "--write-tree", base, head])?;
    let id = dir
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("invalid job directory")?;
    let commit = git(
        &repo,
        &[
            "-c",
            "user.name=Aiur Local CI",
            "-c",
            "user.email=local-ci@localhost",
            "commit-tree",
            &tree,
            "-p",
            base,
            "-p",
            head,
            "-m",
            &format!("Merge pull request #{pr}\n\nAiur Local CI job {id}"),
        ],
    )?;
    git(&repo, &["update-ref", "refs/queue/candidate", &commit])?;
    println!("{commit}");
    Ok(())
}

fn verify_candidate(
    repo: &Path,
    remote: &str,
    branch: &str,
    pr: &str,
    base: &str,
    head: &str,
    candidate: &str,
) -> Result<()> {
    fetch(repo, remote, branch, pr)?;
    exact_refs(repo, base, head)?;
    require(sha(candidate), "invalid tested commit")?;
    require(
        git(repo, &["rev-parse", "refs/queue/candidate"])? == candidate,
        "tested commit changed",
    )?;
    let parents = git(repo, &["show", "-s", "--format=%P", candidate])?;
    require(
        parents == format!("{base} {head}"),
        "candidate parents changed",
    )
}

fn land(
    dir: &Path,
    remote: &str,
    branch: &str,
    pr: &str,
    base: &str,
    head: &str,
    candidate: &str,
) -> Result<i32> {
    let repo = dir.join("candidate.git");
    if let Err(error) = verify_candidate(&repo, remote, branch, pr, base, head, candidate) {
        eprintln!("{error}");
        return Ok(4);
    }

    let output = git_output(
        &repo,
        &[
            "push",
            "--porcelain",
            &format!("--force-with-lease={branch}:{base}"),
            "--",
            remote,
            &format!("{candidate}:{branch}"),
        ],
    )?;
    if output.status.success() {
        return Ok(0);
    }

    // An explicit porcelain rejection proves the single requested ref was
    // not updated. An interrupted transport can leave delivery unknown.
    let rejected = String::from_utf8_lossy(&output.stdout).lines().any(|line| {
        let fields: Vec<_> = line.splitn(3, '\t').collect();
        matches!(fields.as_slice(), ["!", _, reason] if reason.starts_with("[rejected]") || reason.starts_with("[remote rejected]"))
    });
    if rejected {
        Ok(4)
    } else {
        Err("Git delivery outcome unknown".into())
    }
}

fn landed(
    dir: &Path,
    remote: &str,
    branch: &str,
    expected_base: &str,
    candidate: &str,
) -> Result<i32> {
    let repo = dir.join("candidate.git");
    git(&repo, &["check-ref-format", branch])?;
    git(
        &repo,
        &[
            "fetch",
            "--no-tags",
            "--",
            remote,
            &format!("+{branch}:refs/queue/observed"),
        ],
    )?;
    let base = git(&repo, &["rev-parse", "refs/queue/observed"])?;
    require(
        sha(candidate) && sha(expected_base),
        "invalid publish receipt",
    )?;
    if base == expected_base {
        return Ok(3);
    }
    let common = git(&repo, &["merge-base", candidate, &base])?;
    Ok(if common == candidate { 0 } else { 1 })
}

const MEMORY_BYTES: u64 = 8 * 1024 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS: u128 = 30 * 60 * 1000;
const SCOPED_LAUNCH: &str = "aiur local queue: scope verified";
const FALLBACK_WARNING: &str =
    "warning: local merge queue aggregate memory cap unavailable; using a per-process address-space limit";

struct Hook<'a> {
    mode: &'a str,
    runner: &'a str,
    checkout: &'a Path,
    command: &'a str,
    log: &'a Path,
}

impl Hook<'_> {
    fn run(&self, command: &mut Command) -> Result<bool> {
        let output = File::options().append(true).open(self.log)?;
        // The operator's launcher supplies toolchains and isolates the candidate
        // from daemon state. No ambient environment or credentials enter it.
        let status = command
            .arg(self.mode)
            .arg(self.checkout)
            .arg(self.command)
            .env_clear()
            .current_dir(self.checkout)
            .stdin(Stdio::null())
            .stdout(output.try_clone()?)
            .stderr(output)
            .status()?;
        Ok(status.success())
    }

    fn scope_command(&self, executable: &Path, runtime_ms: u128) -> Command {
        let mut scope = Command::new("/usr/bin/systemd-run");
        scope
            .args([
                "--user",
                "--scope",
                "--quiet",
                "--no-ask-password",
                "--expand-environment=no",
                "--description=Aiur local merge queue hook",
                "-p",
                "MemoryMax=8G",
                "-p",
                "KillMode=control-group",
                "-p",
                "OOMPolicy=kill",
                "-p",
                "TimeoutStopSec=1s",
                "-p",
                &format!("RuntimeMaxSec={runtime_ms}ms"),
                "--",
            ])
            .arg(executable)
            .arg("scoped-hook")
            .arg(self.mode)
            .arg(self.runner)
            .arg(self.checkout)
            .arg(self.command)
            .arg(self.log)
            .env_clear()
            .envs(
                ["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"]
                    .into_iter()
                    .filter_map(|key| env::var_os(key).map(|value| (key, value))),
            )
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        scope
    }

    fn run_with_limit(&self, deadline: u128) -> Result<bool> {
        let runtime_ms = remaining_ms(deadline)?;
        if let Ok(child) = self.scope_command(&env::current_exe()?, runtime_ms).spawn() {
            let scope = child.wait_with_output()?;
            if String::from_utf8_lossy(&scope.stdout)
                .lines()
                .any(|line| line == SCOPED_LAUNCH)
            {
                // Once the launcher may have run, especially for publishing,
                // never start it again just because the scope returned an error.
                require(
                    scope.status.code() != Some(2),
                    "scoped hook launcher unavailable",
                )?;
                return Ok(scope.status.success());
            }
        }

        remaining_ms(deadline)?;
        eprintln!("{FALLBACK_WARNING}");
        writeln!(
            File::options().append(true).open(self.log)?,
            "{FALLBACK_WARNING}"
        )?;
        self.run(
            Command::new("/usr/bin/prlimit")
                .args([&format!("--as={MEMORY_BYTES}:{MEMORY_BYTES}"), "--"])
                .arg(self.runner),
        )
    }
}

fn now_ms() -> Result<u128> {
    Ok(SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis())
}

fn remaining_ms(deadline: u128) -> Result<u128> {
    let remaining = deadline.saturating_sub(now_ms()?).min(DEFAULT_TIMEOUT_MS);
    require(remaining > 0, "local merge queue hook deadline expired")?;
    Ok(remaining)
}

fn run_hook(
    dir: &Path,
    mode: &str,
    runner: &str,
    command: &str,
    log: &Path,
    deadline: u128,
) -> Result<bool> {
    let source = dir.join("candidate.git");
    let checkout = dir.join("checkout");
    remove_checkout(&checkout)?;
    fs::create_dir(&checkout)?;
    let hook = Hook {
        mode,
        runner,
        checkout: &checkout,
        command,
        log,
    };
    let result = checkout_candidate(&checkout, &source).and_then(|()| {
        File::create(log)?;
        hook.run_with_limit(deadline)
    });
    remove_checkout(&checkout)?;
    result
}

fn remove_checkout(path: &Path) -> io::Result<()> {
    match fs::remove_dir_all(path) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn checkout_candidate(checkout: &Path, source: &Path) -> Result<()> {
    git(checkout, &["init", "--template="])?;
    let source = source.to_str().ok_or("invalid candidate path")?;
    git(
        checkout,
        &["fetch", "--no-tags", "--", source, "refs/queue/candidate"],
    )?;
    git(checkout, &["checkout", "--detach", "FETCH_HEAD"])?;
    Ok(())
}

fn scoped_hook(hook: Hook<'_>) -> Result<i32> {
    let groups = fs::read_to_string("/proc/self/cgroup")?;
    let group = groups
        .lines()
        .find_map(|line| line.strip_prefix("0::/"))
        .ok_or("unified cgroup unavailable")?;
    let cap = fs::read_to_string(Path::new("/sys/fs/cgroup").join(group).join("memory.max"))?;
    require(
        cap.trim().parse::<u64>()? <= MEMORY_BYTES,
        "aggregate memory cap not applied",
    )?;

    // The parent observes this before any hook can execute. Hook output goes to
    // the job log, so a failed hook can't forge or suppress the launch signal.
    println!("{SCOPED_LAUNCH}");
    io::stdout().flush()?;
    Ok(hook_exit(hook.run(&mut Command::new(hook.runner))?))
}

fn hook_exit(passed: bool) -> i32 {
    // Distinguish a failed gate from infrastructure errors.
    if passed {
        0
    } else {
        10
    }
}

fn run(args: &[String]) -> Result<i32> {
    match args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        ["prepare", dir, remote, branch, pr, base, head] => {
            prepare(Path::new(dir), remote, branch, pr, base, head)?;
            Ok(0)
        }
        ["land", dir, remote, branch, pr, base, head, candidate] => {
            land(Path::new(dir), remote, branch, pr, base, head, candidate)
        }
        ["landed", dir, remote, branch, expected_base, candidate] => {
            landed(Path::new(dir), remote, branch, expected_base, candidate)
        }
        [mode @ ("check" | "publish"), dir, runner, command, log, deadline @ ..]
            if deadline.len() <= 1 =>
        {
            require(
                Path::new(runner).is_absolute(),
                "runner path must be absolute",
            )?;
            let deadline = match deadline {
                [epoch_ms] => epoch_ms.parse()?,
                _ => now_ms()? + DEFAULT_TIMEOUT_MS,
            };
            Ok(hook_exit(run_hook(
                Path::new(dir),
                mode,
                runner,
                command,
                Path::new(log),
                deadline,
            )?))
        }
        ["scoped-hook", mode @ ("check" | "publish"), runner, checkout, command, log] => {
            scoped_hook(Hook {
                mode,
                runner,
                checkout: Path::new(checkout),
                command,
                log: Path::new(log),
            })
        }
        _ => Err("invalid local merge queue invocation".into()),
    }
}

fn main() {
    match run(&env::args().skip(1).collect::<Vec<_>>()) {
        Ok(status) => std::process::exit(status),
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(2);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scope_caps_each_hook_and_preserves_literal_command() {
        let command = r#"printf '%s' "$HOME ${candidate}"#;
        for mode in ["check", "publish"] {
            let hook = Hook {
                mode,
                runner: "/opt/aiur/runner",
                checkout: Path::new("/queue/checkout"),
                command,
                log: Path::new("/queue/hook.log"),
            };
            let scope = hook.scope_command(Path::new("/opt/aiur/local-merge-queue"), 19_756);
            assert_eq!(scope.get_program(), "/usr/bin/systemd-run");
            let args: Vec<_> = scope.get_args().map(|arg| arg.to_str().unwrap()).collect();
            assert_eq!(&args[..2], &["--user", "--scope"]);
            assert!(args.contains(&"--expand-environment=no"));
            for property in [
                "MemoryMax=8G",
                "KillMode=control-group",
                "OOMPolicy=kill",
                "TimeoutStopSec=1s",
                "RuntimeMaxSec=19756ms",
            ] {
                assert!(
                    args.windows(2).any(|pair| pair == ["-p", property]),
                    "{property}"
                );
            }
            assert_eq!(
                &args[args.len() - 8..],
                &[
                    "--",
                    "/opt/aiur/local-merge-queue",
                    "scoped-hook",
                    mode,
                    hook.runner,
                    "/queue/checkout",
                    command,
                    "/queue/hook.log",
                ]
            );
        }
    }
}
