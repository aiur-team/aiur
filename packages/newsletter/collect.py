#!/usr/bin/env python3
"""Write daily repository snapshots. Run --help for source and output options."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from datetime import datetime, timedelta, timezone

from classification import classify
from github import GitHub, ISSUE, PR, REQUEST_CEILING, closing_issue, command
from local_sources import envelope_source, iso, parse_time, read_actions, read_meta, source
from allocation_sources import collect_allocation_evidence, unavailable_evidence


FAILURES = (RuntimeError, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError)


def ticket(node):
    labels = [label["name"] for label in node["labels"]["nodes"]]
    lane = next((label for label in labels if label.startswith(("build-lane:", "feature:"))), None)
    return {"number": node["number"], "title": node["title"], "state": node["state"].lower(),
            "state_reason": node.get("stateReason"), "labels": labels, "lane": lane,
            "class": classify(labels, node["title"]),
            "mobile": any(re.search(r"(?:^|[:-])(mobile|watch)(?:$|[:-])", label) for label in labels),
            "paused": any(label.split(":")[-1] in ("paused", "parked") for label in labels),
            "machine": "nuc" if any(label.startswith("nuc:") for label in labels) else "pc",
            "created_at": node["createdAt"], "closed_at": node.get("closedAt"), "lifecycle": None}


def backlog_to_accept(gh, captured):
    module = Path(__file__).with_name("backlog.mts")
    inputs = json.dumps({"issues": gh.open_issues(), "capturedAt": captured})
    result = subprocess.run(["node", str(module)], input=inputs, capture_output=True, text=True, timeout=30)
    if result.returncode:
        raise RuntimeError("Backlog report could not classify the open issue listing")
    return json.loads(result.stdout)


def collect(repo, state_dir, now, github=None, run=command, instances=(), telemetry_root=None, aiur="aiur"):
    gh = github or GitHub(repo, run)
    start = now - timedelta(hours=24)
    captured = iso(now)
    sources = {}

    def read(name, operation):
        try:
            value = operation()
            sources[name] = source("available", captured)
            return value
        except FAILURES as error:
            sources[name] = source("unavailable", reason=str(error))
            return None

    labels = read("github_phases", gh.phase_labels)
    numbers = None
    if labels is not None:
        # Each phase has its own capped search; program_nodes deduplicates
        # tickets belonging to multiple phases. Include open and closed issues.
        numbers = read("github_program", lambda: [
            node for label in labels
            for node in gh.search("is:issue label:" + json.dumps(label), ISSUE, "Issue")])
    if numbers is None:
        sources.setdefault("github_program", source("unavailable", reason="phase labels unavailable"))
    def program_nodes():
        if any(n["labels"]["pageInfo"]["hasNextPage"] for n in numbers):
            raise RuntimeError("program issue labels truncated")
        return {n["number"]: n for n in numbers}
    nodes = read("github_tickets", program_nodes) if numbers is not None else None
    tickets = [ticket(n) for n in nodes.values()] if nodes is not None else None
    merged = read("github_merges", lambda: gh.search(
        "is:pr is:merged merged:>=" + iso(now - timedelta(hours=48)), PR, "PullRequest"))
    merges = None
    if merged is not None:
        merged = {p["number"]: p for p in merged
                  if p.get("mergedAt") and now - timedelta(hours=48) <= parse_time(p["mergedAt"]) <= now}
        closing = read("github_merge_issues", lambda: gh.issues(
            [n for p in merged.values() if (n := closing_issue(p)) is not None]))
        merges = []
        for pr in merged.values():
            issue = closing_issue(pr)
            related = ticket(closing[issue]) if closing is not None and issue in closing else None
            category = related["class"] if related else classify([], pr["title"])
            if related is None and issue is not None:
                category = None
            merges.append({"number": pr["number"], "merged_at": pr["mergedAt"],
                           "merge_sha": (pr.get("mergeCommit") or {}).get("oid"), "closing_issue": issue,
                           "class": category, "title": pr["title"],
                           "issue_labels": related["labels"] if related else None,
                           "issue_title": related["title"] if related else None,
                           "mobile": related["mobile"] if related else None,
                           "machine": related["machine"] if related else None})

    units = {}
    builds = {}
    for index, instance in enumerate([None, *instances]):
        key = "local" if instance is None else f"instance_{index}"
        args = [aiur] + (["--instance", instance] if instance else [])
        data = read("units_" + key, lambda: json.loads(run(args + ["units", "--scope", "all", "--json"])))
        if data is not None:
            try:
                sources["units_" + key] = envelope_source(data, "units_catalog", now)
                if sources["units_" + key]["state"] == "available":
                    instance_units = {}
                    for row in data["data"]["view"]["rows"]:
                        identity = row["identity"]
                        if "/".join((identity.get("owner", ""), identity.get("repository", ""))).lower() != repo.lower():
                            continue
                        number = int(identity["identifier"])
                        if row["lifecycle"] not in ("running", "allocated", "waiting", "queued", "retrying", "paused", "replaced", "completed", "cancelled"):
                            raise RuntimeError("unknown daemon ticket lifecycle")
                        if any(number in rows and rows[number] != row["lifecycle"] for rows in (units, instance_units)):
                            raise RuntimeError("daemons disagree on ticket lifecycle")
                        instance_units[number] = row["lifecycle"]
                    units.update(instance_units)
            except FAILURES as error:
                sources["units_" + key] = source("unavailable", reason=str(error))
        build = (data or {}).get("auxiliary", {}).get("running_build", {})
        builds[key] = {"sha": build.get("sha"), "built_at": build.get("built_at")}
        try:
            complete = bool(re.fullmatch(r"[0-9a-fA-F]{40}", build.get("sha") or "")
                            and build.get("built_at") and parse_time(build["built_at"]) <= now)
        except (ValueError, TypeError):
            complete = False
        sources["running_build_" + key] = source("available", captured) if complete else source(
            "unavailable", captured if data else None, "daemon build stamp absent or incomplete")
    for row in tickets or []:
        row["lifecycle"] = units.get(row["number"])
    evidence = read("allocation_evidence", lambda: collect_allocation_evidence(
        state_dir, now, nodes or {}, gh, instances, telemetry_root))
    evidence = evidence or unavailable_evidence("allocation evidence collection failed")
    counts = None
    fresh = all(sources["units_" + ("local" if i == 0 else f"instance_{i}")]["state"] == "available"
                for i in range(len(instances) + 1))
    allocation_nodes = read("github_allocation", lambda: gh.issues(units)) if fresh else None
    if allocation_nodes is not None:
        counts = {life: {kind: 0 for kind in ("feature", "test_ci", "tooling", "other")}
                  for life in ("running", "waiting", "paused")}
        for number, lifecycle in units.items():
            row = ticket(allocation_nodes[number])
            life = {"allocated": "running", "queued": "waiting", "retrying": "waiting"}.get(lifecycle, lifecycle)
            if life in counts:
                counts[life][row["class"]] += 1
    sources["allocation"] = source("available", captured) if counts is not None else source(
        "unavailable", reason="complete fresh daemon lifecycles and ticket classifications required")
    sources["agent_hours"] = source("unavailable", reason="daemon CLI does not provide per-ticket active intervals covering this window")
    meta = read("meta", lambda: read_meta(state_dir, start, now))
    actions = read("executor_actions", lambda: read_actions(state_dir, start, now))
    backlog = read("github_backlog", lambda: backlog_to_accept(gh, captured))
    return {"schema_version": 1, "repo": repo, "captured_at": captured,
            "window_start": iso(start), "window_end": captured, "sources": sources,
            "program": {"definition": {"phase_labels": labels, "membership": "any phase:* label; open and closed"},
                        "tickets": sorted(tickets, key=lambda r: r["number"]) if tickets is not None else None},
            "merges": merges, "running_build": builds,
            "allocation": {"units": counts, "agent_hours": None, "agent_hours_reason": sources["agent_hours"]["reason"]},
            "allocation_evidence": evidence,
            "meta": meta, "executor_actions": actions, "backlog_to_accept": backlog,
            "github_cost": {"graphql_points": gh.cost if gh.cost_complete else None,
                            "reported_points": gh.cost, "requests": gh.calls,
                            "reason": None if gh.cost_complete else "one or more request costs unavailable",
                            "request_ceiling": REQUEST_CEILING}}


def write_snapshot(snapshot, directory):
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / (snapshot["captured_at"][:10] + ".json")
    name = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", dir=directory, prefix=".snapshot-", delete=False) as stream:
            name = stream.name
            json.dump(snapshot, stream, indent=2, allow_nan=False)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(name, target)
    finally:
        if name and os.path.exists(name):
            os.unlink(name)
    return target


def discover_repo():
    remote = command(["git", "-C", str(Path.cwd()), "remote", "get-url", "origin"]).strip().rstrip("/")
    match = re.fullmatch(r"(?:https://github\.com/|ssh://git@github\.com/|git@github\.com:)([^/]+/[^/]+?)(?:\.git)?", remote)
    if not match:
        raise RuntimeError("Cannot derive a GitHub repository from origin; specify --repo owner/repo")
    return match[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", help="owner/repo; defaults to the current repository")
    parser.add_argument("--state-dir", type=Path, help="per-repository Aiur state directory")
    parser.add_argument("--out", type=Path, help="snapshot directory (default: <state-dir>/newsletter/snapshots)")
    parser.add_argument("--instance", action="append", default=[], help="additional configured daemon instance; repeatable")
    args = parser.parse_args()
    repo = args.repo or discover_repo()
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo) or any(part in (".", "..") for part in repo.split("/")):
        parser.error("repo must be owner/repo")
    state_dir = args.state_dir or Path.home() / ".aiur" / "repo" / repo
    snapshot = collect(repo, state_dir, datetime.now(timezone.utc), instances=args.instance,
                       telemetry_root=Path.home() / ".aiur" / "logs")
    print(write_snapshot(snapshot, args.out or state_dir / "newsletter" / "snapshots"))


if __name__ == "__main__":
    main()
