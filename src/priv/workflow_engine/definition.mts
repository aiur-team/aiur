export type Gate = {
  question: string;
  authority: "human_required" | "supervisor_allowed";
  authority_basis?: "product" | "spend" | "external_publication" | "security";
  return_to: string | string[];
};

export type Route = {backend?: string; model?: string};

export type Stage = {
  id: string;
  lane: string;
  needs: string[];
  work?: string;
  milestone?: "deploy" | "verify";
  gate?: Gate;
  optional?: true;
  route?: Route;
  verification?: true;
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

function targetList(values: unknown[]): string[] {
  const targets = values.map(identifier);
  if (targets.length < 1 || targets.length > 8 || new Set(targets).size !== targets.length) {
    throw new Invalid("return_to lists 1–8 distinct stages");
  }
  return targets;
}

/** Every stage a gate may send work back to. The first is the default. */
export function returnTargets(gate: Gate): string[] {
  return Array.isArray(gate.return_to) ? gate.return_to : [gate.return_to];
}

function parseRoute(value: unknown): Route {
  const {backend, model} = record(value, ["backend", "model"]);
  if (backend === undefined && model === undefined) throw new Invalid("route names a backend or a model");
  if (model !== undefined && (typeof model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/.test(model))) {
    throw new Invalid("invalid route model");
  }
  return {
    ...(backend === undefined ? {} : {backend: identifier(backend)}),
    ...(model === undefined ? {} : {model: model as string}),
  };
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
    return_to: Array.isArray(return_to) ? targetList(return_to) : identifier(return_to),
  };
}

function parseStage(value: unknown): Stage {
  const {id, lane, needs = [], work, gate, milestone, optional, route, verification} = record(
    value, ["id", "lane", "needs", "work", "gate", "milestone", "optional", "route", "verification"],
  );
  if (!Array.isArray(needs)) throw new Invalid("stage needs must be a list");
  if ((work === undefined) === (gate === undefined)) throw new Invalid("stage requires exactly one of work or gate");
  if (milestone !== undefined && (work === undefined || (milestone !== "deploy" && milestone !== "verify"))) {
    throw new Invalid("milestone must be deploy or verify on a work stage");
  }
  if (optional !== undefined && optional !== true) throw new Invalid("optional must be true when present");
  if (verification !== undefined && verification !== true) throw new Invalid("verification must be true when present");
  if ((route !== undefined || verification !== undefined) && work === undefined) {
    throw new Invalid("route and verification apply to work stages");
  }
  const stage: Stage = {id: identifier(id), lane: identifier(lane), needs: needs.map(identifier)};
  if (new Set(stage.needs).size !== stage.needs.length) throw new Invalid(`duplicate dependency on ${stage.id}`);
  if (optional) stage.optional = true;
  if (work === undefined) return {...stage, gate: parseGate(gate)};
  return {
    ...stage, work: description(work, 4000), milestone: milestone as Stage["milestone"],
    ...(route === undefined ? {} : {route: parseRoute(route)}),
    ...(verification ? {verification: true as const} : {}),
  };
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
    for (const id of stage.gate ? returnTargets(stage.gate) : []) {
      if (!canReturnTo(graph, stage, id, prior)) {
        throw new Invalid(`gate ${stage.id} must return to an earlier work stage in its lane`);
      }
    }
  }
  return {version: 1, id: identifier(id), stages: parsed};
}

/** True when `id` names a work stage in `from`'s lane that runs before it. */
export function canReturnTo(graph: Map<string, Stage>, from: {lane: string}, id: unknown, prior: Set<string>): boolean {
  const target = typeof id === "string" ? graph.get(id) : undefined;
  return !!target?.work && target.lane === from.lane && prior.has(target.id);
}

export function downstream(definition: Definition, stage: string): Set<string> {
  const graph = new Map(definition.stages.map(item => [item.id, item]));
  return new Set(definition.stages.filter(item => ancestors(item.id, graph).has(stage)).map(item => item.id));
}

export function upstream(definition: Definition, stage: string): Set<string> {
  return ancestors(stage, new Map(definition.stages.map(item => [item.id, item])));
}
