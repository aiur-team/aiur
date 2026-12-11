import {Invalid} from "./definition.mts";
import {change, checkExpedite, effectiveGate, finished, gateEvidence, liveTargets, start} from "./engine.mts";
import {expedite, ineligible, pullRequestRejection} from "./expedite.mts";
import type {PullRequest} from "./expedite.mts";
import type {Instance, Operation, Ticket, Answer} from "./engine.mts";
import {definition, files, key, missing, read, ticketId, Unavailable, write} from "./store.mts";
import {interpretation, requestRef, timing} from "./timing.mts";
import {requestLadder} from "./ladder.mts";
import {verificationReceipt} from "./verification.mts";
import {contextKey} from "./revision.mts";

const builtIns = [expedite, requestLadder];

export type Settings = {root: string | null; definitions: string; interval: number | null};
export type Host = (op: string, args: Record<string, unknown>) => Promise<unknown>;

function publicInstance({events: _events, attempts, ...instance}: Instance) {
  return {
    ...instance,
    attempts: attempts.map(({lease, ...attempt}) => ({
      ...attempt, lease: lease ? {expires_at: lease.expires_at} : null,
    })),
  };
}

type WorkOp = Operation | {op: "refresh"; attempt: string; token: string};
const workOps = ["claim", "complete", "revise", "send_back", "refresh"];

function operation(params: unknown): WorkOp {
  const expected = "expected claim, complete, revise, send_back or refresh for an attempt";
  if (!params || typeof params !== "object") throw new Invalid(expected);
  const {op, attempt, token, output = null, artifacts, plan, context, to, reason} = params as Record<string, unknown>;
  if (typeof op !== "string" || !workOps.includes(op) || typeof attempt !== "string" || Buffer.byteLength(attempt) !== 36) {
    throw new Invalid(expected);
  }
  if (op === "claim" && token == null) return {op, attempt};
  if (typeof token !== "string" || Buffer.byteLength(token) !== 36) throw new Invalid("invalid stage lease token");
  switch (op) {
    case "claim": return {op, attempt, token};
    case "revise": return {op, attempt, token, plan, context};
    case "send_back": return {op, attempt, token, to, reason};
    case "refresh": return {op, attempt, token};
  }
  if (Buffer.byteLength(JSON.stringify(output)) > 64_000) throw new Invalid("stage output exceeds 64 KB");
  if (artifacts !== undefined && Buffer.byteLength(JSON.stringify(artifacts)) > 64_000) throw new Invalid("stage artifacts exceed 64 KB");
  return {op: "complete", attempt, token, output, artifacts};
}

function summary(instance: Instance) {
  const active = instance.attempts.filter(attempt => instance.current[attempt.stage] === attempt.id && !attempt.exited_at);
  return {
    ticket: instance.ticket, workflow: instance.definition.id, revision: instance.revision,
    finished: finished(instance), skipped: instance.skipped ?? [], review: instance.review ?? "stages",
    current: active.map(({id, stage, lane, round, status, returned_from}) => {
      const route = instance.definition.stages.find(item => item.id === stage)?.route;
      // The Build view draws a return arrow on a round that a send-back started (#8852).
      return {attempt: id, stage, lane, round, status, ...(route ? {route} : {}), ...(returned_from ? {returned_from: returned_from.stage} : {})};
    }),
  };
}

function errorName(error: unknown) {
  return error instanceof Unavailable ? error.code : error instanceof Error ? error.name : "unknown";
}

export class WorkflowService {
  settings: Settings;
  host: Host;
  active = new Set<string>();
  recovered = false;

  constructor(settings: Settings, host: Host) {
    this.settings = settings;
    this.host = host;
  }

  async call(request: Record<string, unknown>) {
    const {root, definitions} = this.settings;
    const parse = (source: string) => this.host("parse_yaml", {source});
    if (request.op === "types") {
      const types = [...builtIns];
      for (const name of await files(definitions, ".yaml")) {
        if (!builtIns.some(item => item.id + ".yaml" === name)) types.push(await definition(definitions, name.slice(0, -5), parse));
      }
      return types;
    }
    if (request.op === "reconcile") return this.reconcile();
    if (!root) throw new Unavailable("workflow_state_unavailable");
    if (request.op === "instances") return this.instances(root);

    const id = ticketId(request.ticket);
    const instanceKey = key(id);
    switch (request.op) {
      case "expedite_eligibility": return this.classifyExpedite(root, instanceKey, request.facts as Parameters<typeof ineligible>[0]);
      case "expedite_record": return this.recordExpedite(root, instanceKey, request.issue as Ticket);
      case "expedite_pr": return this.verifyExpedite(root, instanceKey, request.pr as PullRequest | null);
      case "start": {
        const ticket = await this.host("open_ticket", {id}) as Ticket;
        const existing = await read(root, instanceKey).catch(error => {
          if (!missing(error)) throw error;
        });
        if (existing) {
          if (existing.definition.id !== request.type) throw new Unavailable("workflow_exists");
          // Start never changes an instance, so a different review mode is refused rather than ignored.
          if (request.review !== undefined && request.review !== (existing.review ?? "stages")) throw new Unavailable("workflow_exists");
          return publicInstance(existing);
        }
        if (request.type === expedite.id) throw new Invalid("expedite starts through the ticket dispatcher");
        const source = request.type === requestLadder.id ? requestLadder : await definition(definitions, request.type, parse);
        const instance = start(ticket, source, new Date().toISOString(), request.skip ?? [], request.review ?? "stages");
        if (request.request_ref !== undefined) {
          const ref = requestRef(request.request_ref);
          const at = await this.host("request_time", ref) as string | null;
          if (!at) throw new Invalid("request_ref must identify a conversation entry written by an operator");
          instance.request_ref = ref;
          instance.request_at = at;
        }
        if (request.interpretation !== undefined) instance.interpretation = interpretation(request.interpretation);
        this.active.add(instanceKey);
        await write(root, instanceKey, instance);
        return publicInstance(instance);
      }
      case "show": return publicInstance(await read(root, instanceKey));
      case "timing": return timing(await read(root, instanceKey), new Date().toISOString());
      case "interpretation": {
        const instance = await read(root, instanceKey);
        instance.interpretation = interpretation(request.interpretation);
        await write(root, instanceKey, instance);
        return publicInstance(instance);
      }
      case "work": return this.work(root, instanceKey, operation(request.params));
      default: throw new Invalid("unknown workflow request");
    }
  }

  private async work(root: string, instanceKey: string, requested: WorkOp) {
    const current = await read(root, instanceKey);
    if (current.fast_lane) throw new Invalid("expedite work is recorded by the ticket dispatcher");
    let op: Operation;
    if (requested.op === "refresh") {
      const entries = await this.host("request_context", {ticket: current.ticket});
      op = {op: "context", attempt: requested.attempt, token: requested.token, entries: Array.isArray(entries) ? entries : []};
    } else if (requested.op === "complete") {
      op = requested;
      const attempt = current.attempts.find(item => item.id === requested.attempt);
      const stage = current.definition.stages.find(item => item.id === attempt?.stage);
      if (stage?.verification && attempt?.status === "running") {
        const receipt = verificationReceipt(requested.output);
        const missing = await this.host("verify_evidence", {ticket: current.ticket, head: receipt.head}) as string[] | null;
        if (missing?.length) throw new Invalid(`verification evidence is missing: ${missing.join("; ")}`);
      }
    } else op = requested;
    const known = new Set((current.request_context ?? []).map(contextKey));
    const instance = change(current, op, new Date().toISOString());
    this.active.add(instanceKey);
    await write(root, instanceKey, instance);
    const projected = publicInstance(instance);
    if (op.op === "claim") return {instance: projected, lease: instance.attempts.find(attempt => attempt.id === op.attempt)!.lease};
    if (op.op === "context") return {instance: projected, context: (instance.request_context ?? []).filter(entry => !known.has(contextKey(entry)))};
    return projected;
  }

  private async instances(root: string) {
    const list = [];
    for (const name of await files(root, ".json")) {
      const instance = await read(root, name.slice(0, -5)).catch(error => {
        if (!missing(error)) throw error;
      });
      if (instance) list.push(summary(instance));
    }
    return list.sort((a, b) => a.ticket.identifier.localeCompare(b.ticket.identifier, undefined, {numeric: true}));
  }

  private optionalInstance(root: string, instanceKey: string) {
    return read(root, instanceKey).catch(error => {
      if (!missing(error)) throw error;
    });
  }

  private async classifyExpedite(root: string, instanceKey: string, facts: Parameters<typeof ineligible>[0]) {
    const existing = await this.optionalInstance(root, instanceKey);
    if (existing && existing.fast_lane?.mode !== "expedite") return {mode: "normal"};
    const reason = ineligible(facts);
    if (reason) {
      if (existing) await this.verifyExpedite(root, instanceKey, null, reason);
      return {mode: "normal", demoted: existing !== undefined};
    }
    return {mode: "expedite", work: expedite.stages[0].work};
  }

  private async recordExpedite(root: string, instanceKey: string, ticket: Ticket) {
    const existing = await this.optionalInstance(root, instanceKey);
    if (existing) return {mode: existing.fast_lane?.mode ?? "normal"};

    const instance = start(ticket, expedite, new Date().toISOString());
    instance.fast_lane = {mode: "expedite"};
    await write(root, instanceKey, instance);
    this.active.add(instanceKey);
    return {mode: "expedite"};
  }

  private async verifyExpedite(root: string, instanceKey: string, pr: PullRequest | null, reason = pullRequestRejection(pr)) {
    const instance = await this.optionalInstance(root, instanceKey);
    if (instance?.fast_lane?.mode !== "expedite") return {mode: "normal"};
    checkExpedite(instance, pr?.head, reason, new Date().toISOString());
    await write(root, instanceKey, instance);
    this.active.add(instanceKey);
    return instance.fast_lane;
  }

  async reconcile() {
    const {root} = this.settings;
    if (!root) return null;
    if (!this.recovered) {
      for (const name of await files(root, ".json")) this.active.add(name.slice(0, -5));
      this.recovered = true;
    }
    for (const instanceKey of this.active) {
      try {
        const instance = await this.reconcileInstance(root, instanceKey, await read(root, instanceKey));
        if (!instance.attempts.some(attempt => attempt.status === "waiting")) this.active.delete(instanceKey);
      } catch (error) {
        if (missing(error)) this.active.delete(instanceKey);
        else console.error(`Workflow reconciliation deferred (${errorName(error)})`);
      }
    }
    return null;
  }

  private async reconcileInstance(root: string, instanceKey: string, instance: Instance) {
    for (const id of Object.values(instance.current)) {
      const attempt = instance.attempts.find(item => item.id === id);
      if (attempt?.status !== "waiting" || instance.current[attempt.stage] !== id) continue;
      try {
        let op: Operation;
        if (attempt.command_id) {
          const answer = await this.host("outcome", {id: attempt.command_id}) as Answer | null;
          if (!answer) continue;
          op = {op: "answer", attempt: id, answer};
        } else {
          const stage = instance.definition.stages.find(item => item.id === attempt.stage)!;
          const request = {ticket: instance.ticket, attempt, gate: effectiveGate(instance, stage), targets: liveTargets(instance, stage), evidence: gateEvidence(instance, stage)};
          const command_id = await this.host("request", request) as string;
          op = {op: "bind", attempt: id, command_id};
        }
        const updated = change(structuredClone(instance), op, new Date().toISOString());
        await write(root, instanceKey, updated);
        instance = updated;
      } catch (error) {
        console.error(`Workflow gate retry pending (${errorName(error)})`);
        // A failed directory sync may have happened after rename. Reload the authoritative record.
        instance = await read(root, instanceKey);
      }
    }

    if (instance.events.length > 0) {
      for (const event of instance.events) {
        if (event.kind === "exited" && event.status === "superseded") {
          const id = instance.attempts.find(item => item.id === event.attempt)?.command_id;
          if (id) await this.host("retire", {id});
        }
        await this.host("publish", {
          kind: event.kind,
          identifier: instance.ticket.identifier,
          payload: {
            ...event, event_key: event.attempt + ":" + event.kind, instance_id: instance.ticket.id,
            ticket_id: instance.ticket.id, workflow: instance.definition.id, revision: instance.revision,
          },
        });
      }
      instance.events = [];
      await write(root, instanceKey, instance);
    }
    return instance;
  }
}
