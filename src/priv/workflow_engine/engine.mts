import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {downstream, Invalid, validate} from "./definition.mts";
import type {FastLane} from "./expedite.mts";
import type {Definition, Stage} from "./definition.mts";
import {artifacts, duration} from "./timing.mts";
import type {Artifact, RequestRef} from "./timing.mts";

export type Ticket = {id: string; identifier: string; title: string; url: string};
type Feedback = {rationale?: string; entries?: unknown[]};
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
  output?: unknown;
};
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
};
export type Answer = {command_id: string; action_id: string; outcome: "approve" | "return"; accepted_at: string; feedback?: Feedback};
export type Operation =
  | {op: "claim"; attempt: string; token?: string}
  | {op: "complete"; attempt: string; token: string; output?: unknown; artifacts?: unknown}
  | {op: "bind"; attempt: string; command_id: string}
  | {op: "answer"; attempt: string; answer: Answer};

export function start(ticket: Ticket, value: unknown, now: string): Instance {
  const definition = validate(value);
  const revision = createHash("sha256").update(JSON.stringify(definition)).digest("hex");
  const instance: Instance = {version: 1, ticket, definition, revision, attempts: [], current: {}, events: []};
  schedule(instance, now);
  return instance;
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

function enter(instance: Instance, stage: Stage, now: string, feedback?: Feedback) {
  const round = (instance.attempts.findLast(item => item.stage === stage.id)?.round ?? 0) + 1;
  const attempt: Attempt = {
    id: randomUUID(), stage: stage.id, lane: stage.lane, round, entered_at: now,
    status: stage.gate ? "waiting" : "ready", feedback,
  };
  instance.current[stage.id] = attempt.id;
  instance.attempts.push(attempt);
  emit(instance, attempt, "entered", now);
  if (stage.gate) emit(instance, attempt, "wait.started", now, {cause: "command_gate"});
}

function schedule(instance: Instance, now: string, retry?: {stage: string; feedback?: Feedback}) {
  for (const stage of instance.definition.stages) {
    if (current(instance, stage.id)) continue;
    if (stage.needs.every(need => current(instance, need)?.status === "completed")) {
      enter(instance, stage, now, retry?.stage === stage.id ? retry.feedback : undefined);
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

function returnTo(instance: Instance, gate: Attempt, answer: Answer, now: string) {
  const target = instance.definition.stages.find(stage => stage.id === gate.stage)!.gate!.return_to;
  exit(instance, gate, "returned", now);
  for (const id of [target, ...downstream(instance.definition, target)]) {
    const attempt = current(instance, id);
    if (attempt && !attempt.exited_at) exit(instance, attempt, "superseded", now);
    delete instance.current[id];
  }
  schedule(instance, now, {stage: target, feedback: answer.feedback});
}

function applyAnswer(instance: Instance, attempt: Attempt, answer: Answer, now: string) {
  if (attempt.status !== "waiting" || attempt.command_id !== answer.command_id || !answer.action_id) {
    throw new Invalid("answer does not match the pending Command");
  }
  attempt.action_id = answer.action_id;
  attempt.wait_ended_at = answer.accepted_at;
  if (answer.outcome === "approve") exit(instance, attempt, "completed", now);
  else if (answer.outcome === "return") returnTo(instance, attempt, answer, now);
  else throw new Invalid("unrecognized Command outcome");
}

function claim(attempt: Attempt, token: string | undefined, now: string) {
  const activeLease = attempt.lease && Date.parse(attempt.lease.expires_at) > Date.parse(now);
  if (attempt.status !== "ready" && attempt.status !== "running") throw new Invalid("attempt cannot be claimed");
  if (activeLease && token !== attempt.lease?.token) throw new Invalid("attempt already claimed");
  if (token && (!activeLease || token !== attempt.lease?.token)) throw new Invalid("attempt lease has expired or changed");
  attempt.lease = {token: token ?? randomUUID(), expires_at: new Date(Date.parse(now) + 300_000).toISOString()};
  attempt.status = "running";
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
      if (attempt.status !== "running" || !attempt.lease || attempt.lease.token !== operation.token || Date.parse(attempt.lease.expires_at) <= Date.parse(now)) {
        throw new Invalid("attempt lease has expired or changed");
      }
      attempt.artifacts = captured;
      attempt.output = operation.output;
      exit(instance, attempt, "completed", now);
      if (attempt.artifacts.length) emit(instance, attempt, "artifacts.captured", now, {artifacts: attempt.artifacts});
      const milestone = instance.definition.stages.find(stage => stage.id === attempt.stage)?.milestone;
      if (milestone) emit(instance, attempt, milestone, now);
      break;
    }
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
