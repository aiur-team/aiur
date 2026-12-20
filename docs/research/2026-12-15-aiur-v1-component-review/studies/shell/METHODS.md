# Counting shell in factory repositories

The [recorded measurements](counts.json) use 11 immutable [Git revisions](pins.json). Aiur, gstack, Symphony and Gas Town match the [feature table](https://github.com/aiur-team/aiur/blob/main/website/src/home/factories.js). Gas City and Beads use the [architecture review](../../DECISIONS.md). The broader comparisons follow the [factory study](../../BENCHMARK.md) and [skill review](../skill-ecosystem.md). These snapshots are a purposeful sample, with no adoption or performance ranking.

## Reproduce

From the repository root use Node 24, Git and a fresh directory. Fetching needs GitHub access. The scan uses local objects and runs no project code. External repositories can also be supplied as existing Git stores named by their last path segment.

```sh
cd docs/research/2026-12-15-aiur-v1-component-review/studies/shell
stores=$(mktemp -d)
node --input-type=module -e '
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
for (const [repo, rev] of Object.entries(JSON.parse(readFileSync("pins.json", "utf8")))) {
  const dir = process.argv[1] + "/" + repo.split("/")[1]
  execFileSync("git", ["init", "--bare", "--quiet", dir])
  execFileSync("git", ["-C", dir, "fetch", "--depth=1", "--no-tags", "https://github.com/" + repo + ".git", rev])
}' "$stores"
node scan.mts "$stores" --list > "$stores/shell.tsv"
node worktree.mts
```

The [scanner](scan.mts) compares its result byte for byte with the committed snapshot by default. The optional TSV lists repository, language bucket, physical lines, path group and filename. To refresh intentionally, update the pins, rerun with `--write`, and recheck citations and interpretation. The [worktree test](worktree.md) is independent of the scan.

## Reading the fields

- Read regular Git blobs, including non-executable files. Skip symlinks, submodules, NUL-containing data, common dependency and output directories, declaration files, minified JS and generated Go protobuf files. See `source` and `excluded` in the scanner for the exact matched extensions and exclusions. Some generated or copied files remain.
- The denominator is physical lines, including comments and blanks, in the matched programming languages and SQL. Markdown, markup, styles, manifests, YAML, Make recipes and other unrecognized files are outside it. An unterminated last line counts. GitHub's language bar uses different rules and units.
- **Bash** requires a first-line Bash interpreter declaration. This includes extensionless executables. **All shell** adds other explicit Unix shell interpreters and unassigned shell suffixes including sourced fragments. A `.sh` suffix alone cannot identify Bash. PowerShell and Windows batch files count toward source only.
- `bashMarkdown` counts Markdown files with a Bash-labelled backtick fence. Inline commands, workflow shell steps, strings in host code and generated hooks contribute no separate Bash lines. Their presence can still make a host depend on Bash.
- `bashByPath` classifies declared Bash lines by likely checks, examples, setup or build entry points, top-level tooling paths and the remainder, in order. `outsideChecksPct` removes the same likely check paths from numerator and denominator. The path rules miss some tests and include some production hooks. Neither the remainder nor this percentage measures shipped runtime. Follow actual callers.
- `uniquePct` counts each source blob once within a repository. This detects identical checked-in copies, while near-duplicates and differently generated versions still count. The primary share counts each path.
- These figures describe the tree at a point in time. They cannot establish authorship, implementation effort, defect rates, invocation frequency, time savings or how much shell a downstream installation needs.

## Independent checks

For a single store, compare the interpreter count against Git and inspect the biggest contributors.

```sh
git -C "$stores/gstack" grep -nI '^#!.*bash' 6bcda130f10340fa84911fddfbcbe4474f95b8df | grep -c ':1:#!'
sort -k3,3nr "$stores/shell.tsv" | head -20
```

Check the sensitivity to path exclusions before generalizing. For example, a skill collection stores most of its product in prose outside the denominator. A project with extensive typed tests can have a much larger denominator than one with comparable operational scripts and fewer tests.
