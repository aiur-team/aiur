// @ts-check
// This TypeScript module uses Node's CommonJS-compatible syntax so the daemon
// can run it with the same Node versions supported by the npm launcher.
const readline = require("node:readline");

/** @typedef {{id: string, paths: string[]}} Component */
/** @typedef {{repo: string, branch: string, head: string, pr?: number, tickets: number[],
 *  running: number[], title_terms: string[], planned_paths: string[], paths: string[],
 *  components: string[], observed_at: number}} Work */
/** @typedef {{self: Work, other: Work, paths: string[], components: string[],
 *   planned: string[], strong: boolean}} Match */

const MAX_AGE_MS = 10 * 60_000;

/** @param {string} pattern */
function pathPattern(pattern) {
  const tokens = pattern.match(/\*\*\/|\*\*|\*|[^*]+/g) ?? [];
  const parts = tokens.map((token) => {
    if (token === "**/") return "(?:.*/)?";
    if (token === "**") return ".*";
    if (token === "*") return "[^/]*";
    return token.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
  });
  return new RegExp("^" + parts.join("") + "$");
}

/** @param {Component[]} manifest */
function componentOwners(manifest) {
  const patterns = manifest.flatMap(({ id, paths }) => paths.map((pattern) => ({
    id,
    specificity: pattern.split("*", 1)[0].length,
    match: pathPattern(pattern),
  })));

  /** @param {string[]} paths */
  return (paths) => {
    const owners = new Set();
    for (const path of paths) {
      const candidates = patterns.filter(({ match }) => match.test(path));
      const specificity = Math.max(...candidates.map((candidate) => candidate.specificity));
      for (const candidate of candidates) {
        if (candidate.specificity === specificity) owners.add(candidate.id);
      }
    }
    return [...owners].sort();
  };
}

/** @param {string[]} left @param {string[]} right */
function shared(left, right) {
  const other = new Set(right);
  return [...new Set(left.filter((entry) => other.has(entry)))].sort();
}

/** @param {Work} row */
function identity(row) {
  return JSON.stringify([row.repo, row.pr ?? (row.branch || row.tickets)]);
}

/** @param {Work} row */
function signals(row) {
  return [`repo:${row.repo}`, ...row.components.map((id) => `component:${id}`), ...row.paths.map((path) => `path:${path}`)];
}

/** @param {Work} self @param {Work} other @returns {Match | undefined} */
function overlap(self, other) {
  const sameRepo = self.repo === other.repo;
  if (identity(self) === identity(other) || (sameRepo && self.tickets.some((ticket) => other.tickets.includes(ticket)))) return;

  const components = shared(self.components, other.components);
  const paths = shared(self.paths, other.paths);
  const planned = shared([...self.paths, ...self.planned_paths], [...other.paths, ...other.planned_paths]);
  const terms = shared(self.title_terms, other.title_terms);
  const strongText = terms.length >= 2 && 2 * terms.length >= 0.8 * (self.title_terms.length + other.title_terms.length);
  const strong = strongText && paths.length > 0;
  const sameRepoOverlap = sameRepo && (paths.length || planned.length || strongText);
  if (strong || components.length || sameRepoOverlap) {
    return {
      self: { ...self, paths: [], planned_paths: [], title_terms: [], components: [] },
      other: { ...other, paths: other.paths.slice(0, 32), planned_paths: [], title_terms: [], components: [] },
      paths: paths.slice(0, 12),
      components: components.slice(0, 12),
      planned: planned.slice(0, 12),
      strong,
    };
  }
}

/** @param {{local: Work[], peers: Work[], manifest: Component[], now: number}} input */
function index({ local, peers, manifest, now }) {
  const owners = componentOwners(manifest);
  const rows = local.map((row) => ({ ...row, components: owners([...row.paths, ...row.planned_paths]) }));
  const candidates = new Map();
  for (const row of [...rows, ...peers]) {
    if (row.observed_at < now - MAX_AGE_MS || row.observed_at > now + 30_000) continue;
    const key = identity(row);
    const previous = candidates.get(key);
    const newest = !previous || previous.observed_at < row.observed_at ? row : previous;
    const running = previous?.head === row.head ? [...new Set([...previous.running, ...row.running])] : newest.running;
    candidates.set(key, { ...newest, running });
  }

  const bySignal = new Map();
  for (const row of candidates.values()) {
    for (const signal of signals(row)) {
      const group = bySignal.get(signal) ?? [];
      group.push(row);
      bySignal.set(signal, group);
    }
  }

  const matches = rows.filter((row) => row.tickets.length > 0).flatMap((row) => {
    const neighbors = new Set(signals(row).flatMap((signal) => bySignal.get(signal) ?? []));
    return [...neighbors]
      .flatMap((other) => overlap(row, other) ?? [])
      .sort((a, b) => Number(b.strong) - Number(a.strong) || b.paths.length - a.paths.length)
      .slice(0, 12);
  });

  return { rows, matches };
}

module.exports = { index };

if (require.main === module) {
  const input = readline.createInterface({ input: process.stdin });
  input.once("line", (line) => {
    input.close();
    process.stdin.pause();
    process.stdout.write(JSON.stringify(index(JSON.parse(line))), () => process.exit(0));
  });
}
