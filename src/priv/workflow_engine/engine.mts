import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {canReturnTo, downstream, Invalid, returnTargets, upstream, validate} from "./definition.mts";
import type {FastLane} from "./expedite.mts";
import type {Definition, Gate, Stage} from "./definition.mts";
import {artifacts, duration, finished} from "./timing.mts";
import type {Artifact, RequestRef} from "./timing.mts";
import {revise, skipSet, takeContext} from "./revision.mts";
import type {ContextEntry, Plan} from "./revision.mts";

export type Ticket = {id: string; identifier: string; title: string; url: string};
export type Feedback = {rationale?: string; entries?: unknown[]};
type Round = {attempt: string; round: number; status: string; output?: unknown; feedback?: Feedback};
type ReturnSource = {stage: string; attempt: string; by: "command_gate" | "stage"; command_id?: string; action_id?: string};
export type Attempt = {
  id: string;
  stage: string;
  lane: string;
  round: number;
  entered_at: string;
  exited_at?: string;
  wait_ended_at?: string;
  artifacts?: Artifact[];
  status: "ready" | "running" | "waiting" | "completed" | "returned" | "superseded";
  lease?: {token: string; expires_at: string};
  command_id?: string;
  action_id?: string;
  feedback?: Feedback;
  returned_from?: ReturnSource;
  earlier_rounds?: Round[];
  plans?: Plan[];
  output?: unknown;
  verdict?: Verdict;
};
type Verdict = {outcome: "approve" | "return"; return_to?: string; rationale?: string};
type EventKind = "entered" | "exited" | "wait.started" | "wait.ended" | "review.round" | "deploy" | "verify" | "artifacts.captured";
type Event = {
  kind: EventKind; attempt: string; stage: string; lane: string; round: number; status: string; at: string;
  duration_ms?: number | null; cause?: "command_gate"; command_id?: string; action_id?: string; artifacts?: Artifact[];
};
export type Instance = {
  version: 1;
  ticket: Ticket;
  definition: Definition;
  revision: string;
  attempts: Attempt[];
  current: Record<string, string>;
  events: Event[];
  fast_lane?: FastLane;
  request_ref?: RequestRef;
  request_at?: string;
  interpretation?: string | null;
  skipped?: string[];
  request_context?: ContextEntry[];
  review?: Review;
  reviewers?: Record<string, Reviewer>;
};
export type Review = "stages" | "final";
export type Reviewer = "requester" | "agent";
export type Answer = {
  command_id: string; action_id: string; outcome: "approve" | "return"; accepted_at: string;
  feedback?: Feedback; return_to?: string | null;
};
export type Operation =
  | {op: "claim"; attempt: string; token?: string}
  | {op: "complete"; attempt: string; token: string; output?: unknown; artifacts?: unknown}
  | {op: "revise"; attempt: string; token: string; plan: unknown; context?: unknown}
  | {op: "send_back"; attempt: string; token: string; to: unknown; reason: unknown}
  | {op: "context"; attempt: string; token: string; entries: unknown[]}
  | {op: "bind"; attempt: string; command_id: string}
  | {op: "answer"; attempt: string; answer: Answer};

export function start(ticket: Ticket, value: unknown, now: string, skip: unknown = [], review: unknown = "stages"): Instance {
  const definition = validate(value);
  if (review !== "stages" && review !== "final") throw new Invalid("review must be stages or final");
  const revision = createHash("sha256").update(JSON.stringify(definition)).digest("hex");
  const instance: Instance = {version: 1, ticket, definition, revision, attempts: [], current: {}, events: []};
  const skipped = skipSet(definition, skip);
  if (skipped.size) instance.skipped = definition.stages.filter(stage => skipped.has(stage.id)).map(stage => stage.id);
  instance.review = review;
  instance.reviewers = reviewers(definition, skipped, review);
  schedule(instance, now);
  return instance;
}

/**
 * Pins who judges each gate. In `final` mode a `product` gate with a later human-required gate goes to the Executor.
 * The last gate, and every gate with a spend, security or publication basis, stays with the requester.
 */
function reviewers(definition: Definition, skipped: Set<string>, review: Review): Record<string, Reviewer> {
  const gates = definition.stages.filter(stage => stage.gate && !skipped.has(stage.id));
  const pinned: Record<string, Reviewer> = {};
  for (const stage of gates) {
    const later = downstream(definition, stage.id);
    // Delegate only when a human-required gate still follows, so final mode always ends with the requester.
    const humanLater = gates.some(other => later.has(other.id) && other.gate!.authority === "human_required");
    const delegated = review === "final" && stage.gate!.authority_basis === "product" && humanLater;
    pinned[stage.id] = stage.gate!.authority === "supervisor_allowed" || delegated ? "agent" : "requester";
  }
  return pinned;
}

/** The gate as this instance raises it: a gate pinned to the agent becomes Executor-answerable. */
export function effectiveGate(instance: Instance, stage: Stage): Gate | undefined {
  if (!stage.gate || instance.reviewers?.[stage.id] !== "agent" || stage.gate.authority === "supervisor_allowed") return stage.gate;
  const {authority_basis: _basis, ...gate} = stage.gate;
  return {...gate, authority: "supervisor_allowed"};
}

export {finished};

/** Gate targets that still apply to this instance. */
export function liveTargets(instance: Instance, stage: Stage): string[] {
  const skipped = new Set(instance.skipped ?? []);
  return stage.gate ? returnTargets(stage.gate).filter(id => !skipped.has(id)) : [];
}

export function checkExpedite(instance: Instance, head: string | undefined, reason: string | undefined, now: string) {
  const attempt = current(instance, "implementation")!;
  instance.fast_lane = {mode: reason ? "normal" : "expedite", reason, checked_head: head};
  attempt.output = {head, reason};
  if (!attempt.exited_at) exit(instance, attempt, reason ? "superseded" : "completed", now);
}

function current(instance: Instance, stage: string): Attempt | undefined {
  return instance.attempts.findLast(attempt => attempt.id === instance.current[stage]);
}

function emit(instance: Instance, attempt: Attempt, kind: EventKind, at: string, details: Partial<Event> = {}) {
  const {id, stage, lane, round, status} = attempt;
  instance.events.push({kind, attempt: id, stage, lane, round, status, at, ...details});
}

const earlierRoundLimit = 10;

type Retry ={stage: string; feedback?: Feedback; from: ReturnSource};

function enter(instance: Instance, stage: Stage, now: string, retry?: Retry) {
  const earlier = instance.attempts.filter(item => item.stage === stage.id);
  const attempt: Attempt = {
    id: randomUUID(), stage: stage.id, lane: stage.lane, round: (earlier.at(-1)?.round ?? 0) + 1, entered_at: now,
    status: stage.gate ? "waiting" : "ready", feedback: retry?.feedback,
  };
  if (retry) attempt.returned_from = retry.from;
  // Each later round carries a compact record of the latest rounds before it, so the stage sees what was tried.
  // Older rounds stay in `attempts`; the cap keeps repeated send-backs from growing the instance quadratically.
  if (earlier.length) {
    attempt.earlier_rounds = earlier.slice(-earlierRoundLimit).map(({id, round, status, output, feedback}) => ({attempt: id, round, status, output, feedback}));
  }
  instance.current[stage.id] = attempt.id;
  instance.attempts.push(attempt);
  emit(instance, attempt, "entered", now);
  if (stage.gate) emit(instance, attempt, "wait.started", now, {cause: "command_gate"});
}

function schedule(instance: Instance, now: string, retry?: Retry) {
  const skipped = new Set(instance.skipped ?? []);
  const graph = new Map(instance.definition.stages.map(stage => [stage.id, stage]));
  // A skipped stage passes its needs through, so a stage after it still waits for the work before it.
  const satisfied = (id: string): boolean =>
    skipped.has(id) ? graph.get(id)!.needs.every(satisfied) : current(instance, id)?.status === "completed";
  for (const stage of instance.definition.stages) {
    if (skipped.has(stage.id) || current(instance, stage.id)) continue;
    if (stage.needs.every(satisfied)) {
      enter(instance, stage, now, retry?.stage === stage.id ? retry : undefined);
    }
  }
}

function exit(instance: Instance, attempt: Attempt, status: "completed" | "returned" | "superseded", now: string) {
  const waiting = attempt.status === "waiting";
  attempt.status = status;
  attempt.exited_at = now;
  emit(instance, attempt, "exited", now, {duration_ms: duration(attempt.entered_at, now)});
  if (waiting) {
    const {command_id, action_id, entered_at} = attempt;
    const ended = attempt.wait_ended_at ?? now;
    const receipt = {command_id, action_id, duration_ms: duration(entered_at, ended)};
    emit(instance, attempt, "wait.ended", ended, {...receipt, cause: "command_gate"});
    if (action_id) emit(instance, attempt, "review.round", ended, receipt);
  }
}

function returnTo(instance: Instance, from: Attempt, target: string, feedback: Feedback | undefined, source: ReturnSource, now: string) {
  exit(instance, from, "returned", now);
  for (const id of [target, ...downstream(instance.definition, target)]) {
    const attempt = current(instance, id);
    if (attempt && !attempt.exited_at) exit(instance, attempt, "superseded", now);
    delete instance.current[id];
  }
  schedule(instance, now, {stage: target, feedback, from: source});
}

function applyAnswer(instance: Instance, attempt: Attempt, answer: Answer, now: string) {
  if (attempt.status !== "waiting" || attempt.command_id !== answer.command_id || !answer.action_id) {
    throw new Invalid("answer does not match the pending Command");
  }
  attempt.action_id = answer.action_id;
  attempt.wait_ended_at = answer.accepted_at;
  const rationale = typeof answer.feedback?.rationale === "string" && answer.feedback.rationale ? {rationale: answer.feedback.rationale} : {};
  if (answer.outcome === "approve") {
    attempt.verdict = {outcome: "approve", ...rationale};
    exit(instance, attempt, "completed", now);
  } else if (answer.outcome === "return") {
    const targets = liveTargets(instance, instance.definition.stages.find(stage => stage.id === attempt.stage)!);
    const target = answer.return_to ?? targets[0];
    if (!targets.includes(target)) throw new Invalid("the verdict names a stage this gate cannot return to");
    attempt.verdict = {outcome: "return", return_to: target, ...rationale};
    const source: ReturnSource = {stage: attempt.stage, attempt: attempt.id, by: "command_gate", command_id: answer.command_id, action_id: answer.action_id};
    returnTo(instance, attempt, target, answer.feedback, source, now);
  } else throw new Invalid("unrecognized Command outcome");
}

function sendBack(instance: Instance, attempt: Attempt, to: unknown, reason: unknown, now: string) {
  const graph = new Map(instance.definition.stages.map(stage => [stage.id, stage]));
  if (!canReturnTo(graph, attempt, to, upstream(instance.definition, attempt.stage)) || instance.skipped?.includes(to as string)) {
    throw new Invalid("a stage can send work back only to an earlier work stage in its lane");
  }
  if (typeof reason !== "string" || !reason.trim() || Buffer.byteLength(reason) > 8_000) {
    throw new Invalid("send_back needs a reason of at most 8 KB");
  }
  returnTo(instance, attempt, to as string, {rationale: reason.trim()}, {stage: attempt.stage, attempt: attempt.id, by: "stage"}, now);
}

function holdsLease(attempt: Attempt, token: string, now: string) {
  if (attempt.status !== "running" || !attempt.lease || attempt.lease.token !== token || Date.parse(attempt.lease.expires_at) <= Date.parse(now)) {
    throw new Invalid("attempt lease has expired or changed");
  }
}

function claim(attempt: Attempt, token: string | undefined, now: string) {
  const activeLease = attempt.lease && Date.parse(attempt.lease.expires_at) > Date.parse(now);
  if (attempt.status !== "ready" && attempt.status !== "running") throw new Invalid("attempt cannot be claimed");
  if (activeLease && token !== attempt.lease?.token) throw new Invalid("attempt already claimed");
  if (token && (!activeLease || token !== attempt.lease?.token)) throw new Invalid("attempt lease has expired or changed");
  attempt.lease = {token: token ?? randomUUID(), expires_at: new Date(Date.parse(now) + 300_000).toISOString()};
  attempt.status = "running";
}

/** What a gate's reviewer needs: the current output of every earlier work stage and the verdicts given so far. */
export function gateEvidence(instance: Instance, stage: Stage) {
  const before = upstream(instance.definition, stage.id);
  const stages = instance.definition.stages
    .filter(item => item.work && before.has(item.id))
    .map(item => current(instance, item.id))
    .filter(attempt => attempt?.status === "completed")
    .map(attempt => ({stage: attempt!.stage, round: attempt!.round, output: attempt!.output ?? null, artifacts: attempt!.artifacts ?? []}));
  const verdicts = instance.attempts
    // Only this gate's and earlier gates' verdicts: they cannot change while this gate waits.
    .filter(attempt => attempt.verdict && (attempt.stage === stage.id || before.has(attempt.stage)))
    .slice(-earlierRoundLimit)
    .map(({stage, round, verdict, command_id}) => ({stage, round, ...verdict, command_id}));
  return {stages, verdicts};
}

export function change(instance: Instance, operation: Operation, now: string): Instance {
  const attempt = instance.attempts.findLast(value => value.id === operation.attempt);
  if (!attempt) throw new Invalid("attempt not found");
  if (instance.current[attempt.stage] !== attempt.id) throw new Invalid("attempt was superseded");
  switch (operation.op) {
    case "claim": claim(attempt, operation.token, now); break;
    case "complete": {
      const captured = artifacts(operation.artifacts, now);
      if (attempt.status === "completed" && attempt.lease?.token === operation.token) {
        if (!isDeepStrictEqual(attempt.output, operation.output)) throw new Invalid("completed attempt output changed");
        if (!isDeepStrictEqual(attempt.artifacts ?? [], captured)) throw new Invalid("completed attempt artifacts changed");
        return instance;
      }
      holdsLease(attempt, operation.token, now);
      attempt.artifacts = captured;
      attempt.output = operation.output;
      exit(instance, attempt, "completed", now);
      if (attempt.artifacts.length) emit(instance, attempt, "artifacts.captured", now, {artifacts: attempt.artifacts});
      const milestone = instance.definition.stages.find(stage => stage.id === attempt.stage)?.milestone;
      if (milestone) emit(instance, attempt, milestone, now);
      break;
    }
    case "revise":
      holdsLease(attempt, operation.token, now);
      revise(instance, attempt, operation.plan, operation.context, now);
      break;
    case "send_back":
      holdsLease(attempt, operation.token, now);
      sendBack(instance, attempt, operation.to, operation.reason, now);
      break;
    case "context":
      holdsLease(attempt, operation.token, now);
      takeContext(instance, operation.entries, now);
      break;
    case "bind":
      if (attempt.status !== "waiting" || (attempt.command_id && attempt.command_id !== operation.command_id)) {
        throw new Invalid("Command does not match the pending stage");
      }
      attempt.command_id = operation.command_id;
      break;
    case "answer": applyAnswer(instance, attempt, operation.answer, now); break;
  }
  schedule(instance, now);
  return instance;
}
