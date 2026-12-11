#!/usr/bin/env python3
"""Run only tests named by src/test/quarantine.d/<ticket>.txt; `--check` only validates the list."""

from pathlib import Path
import re
import subprocess
import sys
from datetime import date, timedelta


ROOT = Path(__file__).resolve().parents[1]
LIST_DIR = ROOT / "src/test/quarantine.d"
LIST_DIR_PATH = "src/test/quarantine.d"
TESTS = ROOT / "src/test"

# Any Elixir module alias; Aiur.TestQuarantine.valid_module?/1 uses the same pattern.
MODULE_NAME = r"[A-Z][A-Za-z0-9_]*(?:\.[A-Z][A-Za-z0-9_]*)*"
STRING = r'"((?:[^"\\]|\\.)*)"'
MODULE_PATTERN = re.compile(r"^\s*defmodule\s+([A-Za-z0-9_.]+)\s+do\b")
DESCRIBE_PATTERN = re.compile(r"^\s*describe\s+" + STRING)
TEST_PATTERN = re.compile(r"^\s*test\s+" + STRING)


def entries(path, grandfathered=frozenset(), today=None):
    today = today or date.today()
    maximum = today + timedelta(days=14)
    result = []
    for number, raw in enumerate(path.read_text().splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        fields = line.split("\t")
        if len(fields) != 4 or not re.fullmatch(MODULE_NAME, fields[0]) or not fields[1] or not re.fullmatch(r"#?[1-9][0-9]*", fields[2]) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", fields[3]):
            raise ValueError(f"invalid quarantine entry at {path}:{number}")
        row = tuple(fields)
        expiry = date.fromisoformat(fields[3])
        if expiry > maximum and row not in grandfathered:
            raise ValueError(f"quarantine expiry exceeds 14 days at {path}:{number}")
        result.append(row)
    return result


def listed_entries(directory=LIST_DIR, grandfathered=frozenset(), today=None):
    """Rows of every <ticket>.txt in the directory; a row must name its file's ticket."""
    result = []
    for path in sorted(directory.glob("*.txt")):
        rows = entries(path, grandfathered, today)
        if any(row[2].lstrip("#") != path.stem for row in rows):
            raise ValueError(f"every row in {path} must name ticket #{path.stem}")
        result.extend(rows)
    return result


def rows_at(ref):
    """The quarantine rows at a git ref, or None when the ref cannot be read."""
    tree = subprocess.run(["git", "ls-tree", "--name-only", f"{ref}:{LIST_DIR_PATH}"], cwd=ROOT, capture_output=True, text=True, check=False)
    if tree.returncode == 0:
        names = [name for name in tree.stdout.splitlines() if name.endswith(".txt")]
        text = "".join(subprocess.run(["git", "show", f"{ref}:{LIST_DIR_PATH}/{name}"], cwd=ROOT, capture_output=True, text=True, check=True).stdout for name in names)
    else:
        # Refs from before the split keep every row in one file.
        old = subprocess.run(["git", "show", f"{ref}:src/test/quarantine.txt"], cwd=ROOT, capture_output=True, text=True, check=False)
        if old.returncode != 0:
            return None
        text = old.stdout
    return frozenset(tuple(line.rstrip().split("\t")) for line in text.splitlines() if line and not line.startswith("#") and len(line.split("\t")) == 4)


def baseline_entries():
    merge_base = subprocess.run(["git", "merge-base", "HEAD", "origin/main"], cwd=ROOT, capture_output=True, text=True, check=False)
    refs = ([merge_base.stdout.strip()] if merge_base.returncode == 0 else []) + ["origin/main", "HEAD^"]
    for ref in refs:
        rows = rows_at(ref)
        if rows is not None:
            return rows
    raise RuntimeError("cannot read base quarantine list to identify grandfathered expiries")


def decode(literal):
    return bytes(literal, "utf-8").decode("unicode_escape")


def scan(tests_root=TESTS):
    """Yield (module, name, path, line) per literal test; name is ExUnit's, describe prefix included."""
    for path in sorted(tests_root.rglob("*_test.exs")):
        # Formatted code closes a block with `end` at the block's own indent.
        stack = []
        for line_number, line in enumerate(path.read_text().splitlines(), 1):
            if not line.strip():
                continue
            indent = len(line) - len(line.lstrip())
            while stack and indent <= stack[-1][0]:
                stack.pop()
            module = next((name for _, kind, name in reversed(stack) if kind == "module"), None)
            if match := MODULE_PATTERN.match(line):
                stack.append((indent, "module", f"{module}.{match.group(1)}" if module else match.group(1)))
            elif match := DESCRIBE_PATTERN.match(line):
                stack.append((indent, "describe", decode(match.group(1))))
            elif (match := TEST_PATTERN.match(line)) and module:
                describe = next((name for _, kind, name in reversed(stack) if kind == "describe"), None)
                name = decode(match.group(1))
                yield module, f"{describe} {name}" if describe else name, path, line_number


def selectors(tests_root=TESTS, listed=None):
    """Resolve every entry to focused test locations; an entry that is not exactly one test fails."""
    listed = listed_entries(grandfathered=baseline_entries()) if listed is None else listed
    tests = list(scan(tests_root))
    problems = []
    selected = set()
    for module, name, _ticket, _expires in listed:
        if name == "*":
            found = [(path, line) for test_module, _, path, line in tests if test_module == module]
            if not found:
                problems.append(f"{module} :: * matches no test")
        else:
            # The blocking run excludes by ExUnit test name alone, so the name must be unique suite-wide.
            named = [(test_module, path, line) for test_module, test_name, path, line in tests if test_name == name]
            found = [(path, line) for test_module, path, line in named if test_module == module]
            if len(found) != 1 or len(named) != 1:
                problems.append(f"{module} :: {name} matches {len(found)} test(s) in its module and {len(named)} suite-wide")
        selected.update(f"{path.relative_to(tests_root.parent).as_posix()}:{line}" for path, line in found)
    if problems:
        raise ValueError("each entry must name exactly one test by its full ExUnit name, describe prefix included: " + "; ".join(problems))
    return sorted(selected)


def main():
    try:
        selected = selectors(listed=listed_entries(grandfathered=baseline_entries()))
    except (OSError, ValueError) as error:
        print(f"quarantine selection failed: {error}", file=sys.stderr)
        return 2
    if not selected:
        print("quarantine list selected no tests", file=sys.stderr)
        return 2
    if "--check" in sys.argv[1:]:
        print(f"quarantine list ok: {len(selected)} test location(s)")
        return 0
    print("Quarantined tests selected:")
    print("\n".join(f"- {item}" for item in selected))
    return subprocess.run(["mix", "test", *selected, "--max-cases", "4"], cwd=ROOT / "src", check=False).returncode


if __name__ == "__main__":
    raise SystemExit(main())
