export type Gate = {
  question: string;
  authority: "human_required" | "supervisor_allowed";
  authority_basis?: "product" | "spend" | "external_publication" | "security";
  return_to: string;
};

export type Stage = {
  id: string;
  lane: string;
  needs: string[];
  work?: string;
  milestone?: "deploy" | "verify";
  gate?: Gate;
};

export type Definition = {version: 1; id: string; stages: Stage[]};

export class Invalid extends Error {}

const slug = /^[a-z][a-z0-9_-]{0,39}$/;
const bases = new Set(["product", "spend", "external_publication", "security"]);

function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Invalid("expected an object");
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new Invalid(`unknown field ${key}`);
  }
  return value as Record<string, unknown>;
}

function identifier(value: unknown): string {
  if (typeof value !== "string" || !slug.test(value)) throw new Invalid("invalid identifier");
  return value;
}

function description(value: unknown, limit: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit) {
    throw new Invalid(`expected nonempty text of at most ${limit} characters`);
  }
  return value.trim();
}

function parseGate(value: unknown): Gate {
  const {question, authority, authority_basis, return_to} = record(
    value, ["question", "authority", "authority_basis", "return_to"],
  );
  if (authority !== "supervisor_allowed" && authority !== "human_required") {
    throw new Invalid("a gate must declare its Command authority");
  }
  if (authority === "human_required" && !bases.has(authority_basis as string)) {
    throw new Invalid("a human-required gate must declare an authority basis");
  }
  if (authority === "supervisor_allowed" && authority_basis !== undefined) {
    throw new Invalid("authority_basis applies to human-required Commands");
  }
  return {
    question: description(question, 400),
    authority,
    authority_basis: authority_basis as Gate["authority_basis"],
    return_to: identifier(return_to),
  };
}

function parseStage(value: unknown): Stage {
  const {id, lane, needs = [], work, gate, milestone} = record(value, ["id", "lane", "needs", "work", "gate", "milestone"]);
  if (!Array.isArray(needs)) throw new Invalid("stage needs must be a list");
  if ((work === undefined) === (gate === undefined)) throw new Invalid("stage requires exactly one of work or gate");
  if (milestone !== undefined && (work === undefined || (milestone !== "deploy" && milestone !== "verify"))) {
    throw new Invalid("milestone must be deploy or verify on a work stage");
  }
  const stage = {id: identifier(id), lane: identifier(lane), needs: needs.map(identifier)};
  if (new Set(stage.needs).size !== stage.needs.length) throw new Invalid(`duplicate dependency on ${stage.id}`);
  return work === undefined
    ? {...stage, gate: parseGate(gate)}
    : {...stage, work: description(work, 4000), milestone: milestone as Stage["milestone"]};
}

function ancestors(id: string, graph: Map<string, Stage>): Set<string> {
  const stage = graph.get(id);
  if (!stage) throw new Invalid(`unknown stage ${id}`);
  const visited = new Set<string>();
  function visit(key: string, active: Set<string>) {
    if (active.has(key)) throw new Invalid(`cyclic dependency at ${key}`);
    if (visited.has(key)) return;
    const dependency = graph.get(key);
    if (!dependency) throw new Invalid(`unknown stage ${key}`);
    visited.add(key);
    for (const need of dependency.needs) visit(need, new Set([...active, key]));
  }
  for (const need of stage.needs) visit(need, new Set([id]));
  return visited;
}

export function validate(value: unknown): Definition {
  const {version, id, stages} = record(value, ["version", "id", "stages"]);
  if (version !== 1 || !Array.isArray(stages) || stages.length < 1 || stages.length > 64) {
    throw new Invalid("expected version 1 with 1–64 stages");
  }
  const parsed = stages.map(parseStage);
  const graph = new Map(parsed.map(stage => [stage.id, stage]));
  if (graph.size !== parsed.length) throw new Invalid("duplicate stage id");
  for (const stage of parsed) {
    const prior = ancestors(stage.id, graph);
    if (stage.gate) {
      const target = graph.get(stage.gate.return_to);
      if (!target?.work || target.lane !== stage.lane || !prior.has(target.id)) {
        throw new Invalid(`gate ${stage.id} must return to an earlier work stage in its lane`);
      }
    }
  }
  return {version: 1, id: identifier(id), stages: parsed};
}

export function downstream(definition: Definition, stage: string): Set<string> {
  const graph = new Map(definition.stages.map(item => [item.id, item]));
  return new Set(definition.stages.filter(item => ancestors(item.id, graph).has(stage)).map(item => item.id));
}
