import { createInterface } from "node:readline";

type Route = { backend: string; model: string | null; effort: string | null };
type Sources = { backend: string; model: string; effort: string };
type Saved = { backend: string; model: string | null; effort: string | null } | null;
type Input = {
  operation: "read" | "validate";
  route: Route;
  sources: Sources;
  saved: Saved;
  allowed: string[];
  backendEfforts: string[];
  support: string;
  effort?: unknown;
};

function decide(input: Input) {
  if (input.operation === "validate") return { accepted: typeof input.effort === "string" && input.allowed.includes(input.effort) };

  const { route, sources, saved } = input;
  const override = saved?.effort || null;
  const sameRoute = saved && saved.backend === route.backend && saved.model === route.model;
  if (override && !sameRoute && !input.allowed.includes(override)) return { error: "route_changed" };
  if (!override && saved && saved.effort === null && route.backend === "codex" && !route.effort) return { error: "default_effort_unavailable" };
  if (!override && input.support === "available" && route.effort && !input.allowed.includes(route.effort)) return { error: "invalid_routed_effort" };

  const routedEffort = route.effort && input.backendEfforts.includes(route.effort) ? route.effort : null;
  const effectiveEffort = routedEffort;
  return {
    backend: { value: route.backend, source: sources.backend },
    model: { value: route.model, source: sources.model },
    effort: { value: override || effectiveEffort, source: override ? "override" : effectiveEffort && effectiveEffort === routedEffort ? sources.effort : "default" },
    allowed_efforts: input.allowed,
    effort_override: override,
    effort_support: input.support,
  };
}

const lines = createInterface({ input: process.stdin });
lines.once("line", (line) => {
  lines.close();
  process.stdin.destroy();
  process.stdout.write(JSON.stringify(decide(JSON.parse(line) as Input)));
});
