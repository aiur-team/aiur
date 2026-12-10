import {Invalid, returnTargets} from "./definition.mts";
import type {Definition} from "./definition.mts";
import type {Attempt, Instance} from "./engine.mts";

/** A ticket comment taken into the instance as fresh request context. Bodies are untrusted data. */
export type ContextEntry = {id: string; author: string | null; trusted: boolean; at: string | null; body: string; taken_at: string};
export type Plan = {at: string; plan: string; context: string[]};

const contextLimit = 200;
const planLimit = 50;
const bodyLimit = 4_000;

/** Validates a start-time skip list. Gates left with no stage to return to are skipped with their targets. */
export function skipSet(definition: Definition, value: unknown): Set<string> {
  if (!Array.isArray(value) || value.length > definition.stages.length) throw new Invalid("skip must be a list of stage IDs");
  const skipped = new Set<string>();
  for (const id of value) {
    const stage = definition.stages.find(item => item.id === id);
    if (!stage) throw new Invalid(`unknown stage ${String(id)}`);
    if (!stage.optional) throw new Invalid(`stage ${stage.id} is not optional`);
    skipped.add(stage.id);
  }
  for (const stage of definition.stages) {
    if (stage.gate && !skipped.has(stage.id) && returnTargets(stage.gate).every(id => skipped.has(id))) {
      if (!stage.optional) throw new Invalid(`gate ${stage.id} would have no stage to return to`);
      skipped.add(stage.id);
    }
  }
  if (definition.stages.every(stage => skipped.has(stage.id))) throw new Invalid("a workflow needs at least one stage");
  return skipped;
}

/** Records a stage's revised plan and the request context that prompted it. */
export function revise(instance: Instance, attempt: Attempt, plan: unknown, context: unknown, now: string) {
  if (typeof plan !== "string" || !plan.trim() || Buffer.byteLength(plan) > 16_000) {
    throw new Invalid("a plan revision needs text of at most 16 KB");
  }
  const refs = context ?? [];
  const known = new Set((instance.request_context ?? []).map(entry => entry.id));
  if (!Array.isArray(refs) || refs.length > contextLimit || refs.some(ref => typeof ref !== "string" || !known.has(ref))) {
    throw new Invalid("plan context must name request context already taken into the instance");
  }
  const plans = attempt.plans ?? [];
  if (plans.length >= planLimit) throw new Invalid(`a stage attempt records at most ${planLimit} plan revisions`);
  attempt.plans = [...plans, {at: now, plan: plan.trim(), context: refs as string[]}];
}

function contextEntry(value: unknown, now: string): ContextEntry {
  const {id, author, trusted, at, body} = (value ?? {}) as Record<string, unknown>;
  if ((typeof id !== "string" && typeof id !== "number") || typeof body !== "string") throw new Invalid("invalid request context");
  return {
    id: String(id).slice(0, 80),
    author: typeof author === "string" ? author.slice(0, 80) : null,
    trusted: trusted === true,
    at: typeof at === "string" ? at.slice(0, 40) : null,
    body: body.slice(0, bodyLimit),
    taken_at: now,
  };
}

/** An edited comment keeps its id but changes `at`, so the pair identifies one version of it. */
export const contextKey = (entry: ContextEntry) => `${entry.id}@${entry.at ?? ""}`;

/** Adds request context the instance has not seen yet and returns only the new entries. */
export function takeContext(instance: Instance, values: unknown[], now: string): ContextEntry[] {
  const existing = instance.request_context ?? [];
  const seen = new Set(existing.map(contextKey));
  const fresh: ContextEntry[] = [];
  for (const value of values) {
    const entry = contextEntry(value, now);
    if (seen.has(contextKey(entry))) continue;
    seen.add(contextKey(entry));
    fresh.push(entry);
  }
  // Keep the newest entries when a long-running request outgrows the cap.
  if (fresh.length) instance.request_context = [...existing, ...fresh].slice(-contextLimit);
  return fresh;
}
