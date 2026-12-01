//! Builds, tests, and conditionally lands an exact two-parent Git commit.
use std::env;
use std::fs::{self, File};
use std::io;
use std::path::Path;
use std::process::{Command, Output, Stdio};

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

fn run_hook(dir: &Path, mode: &str, runner: &str, command: &str, log: &Path) -> Result<bool> {
    let source = dir.join("candidate.git");
    let checkout = dir.join("checkout");
    remove_checkout(&checkout)?;
    fs::create_dir(&checkout)?;
    let result = hook(&checkout, &source, mode, runner, command, log);
    remove_checkout(&checkout)?;
    result
}

fn remove_checkout(path: &Path) -> io::Result<()> {
    match fs::remove_dir_all(path) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn hook(
    checkout: &Path,
    source: &Path,
    mode: &str,
    runner: &str,
    command: &str,
    log: &Path,
) -> Result<bool> {
    git(checkout, &["init", "--template="])?;
    let source = source.to_str().ok_or("invalid candidate path")?;
    git(
        checkout,
        &["fetch", "--no-tags", "--", source, "refs/queue/candidate"],
    )?;
    git(checkout, &["checkout", "--detach", "FETCH_HEAD"])?;
    let output = File::create(log)?;
    // The operator's launcher supplies toolchains and isolates the candidate from
    // daemon state. No daemon credentials or ambient environment cross this call.
    // A hard address-space limit follows the launcher and each child it starts.
    let status = Command::new("/usr/bin/prlimit")
        .args([
            "--as=8589934592:8589934592", // 8 GiB
            "--",
            runner,
            mode,
            checkout.to_str().ok_or("invalid checkout path")?,
            command,
        ])
        .env_clear()
        .current_dir(checkout)
        .stdin(Stdio::null())
        .stdout(output.try_clone()?)
        .stderr(output)
        .status()?;
    Ok(status.success())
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
        [mode @ ("check" | "publish"), dir, runner, command, log] => {
            require(
                Path::new(runner).is_absolute(),
                "runner path must be absolute",
            )?;
            Ok(
                if run_hook(Path::new(dir), mode, runner, command, Path::new(log))? {
                    0
                } else {
                    // Kept distinct from Git, launcher, or admission infrastructure errors.
                    10
                },
            )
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
