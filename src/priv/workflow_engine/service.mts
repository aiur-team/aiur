import {Invalid} from "./definition.mts";
import {change, checkExpedite, start} from "./engine.mts";
import {expedite, ineligible, pullRequestRejection, slotCap} from "./expedite.mts";
import type {PullRequest} from "./expedite.mts";
import type {Instance, Operation, Ticket, Answer} from "./engine.mts";
import {definition, files, key, missing, read, ticketId, Unavailable, write} from "./store.mts";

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

function operation(params: unknown): Operation {
  if (!params || typeof params !== "object") throw new Invalid("expected claim or complete for an attempt");
  const {op, attempt, token, output = null} = params as Record<string, unknown>;
  if ((op !== "claim" && op !== "complete") || typeof attempt !== "string" || Buffer.byteLength(attempt) !== 36) {
    throw new Invalid("expected claim or complete for an attempt");
  }
  if (op === "claim" && token == null) return {op, attempt};
  if (typeof token !== "string" || Buffer.byteLength(token) !== 36) throw new Invalid("invalid stage lease token");
  if (Buffer.byteLength(JSON.stringify(output)) > 64_000) throw new Invalid("stage output exceeds 64 KB");
  return op === "claim" ? {op, attempt, token} : {op, attempt, token, output};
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
      const types = [expedite];
      for (const name of await files(definitions, ".yaml")) {
        if (name !== "expedite.yaml") types.push(await definition(definitions, name.slice(0, -5), parse));
      }
      return types;
    }
    if (request.op === "reconcile") return this.reconcile();
    if (!root) throw new Unavailable("workflow_state_unavailable");

    const id = ticketId(request.ticket);
    const instanceKey = key(id);
    switch (request.op) {
      case "expedite_dispatch": return this.dispatchExpedite(root, instanceKey, request);
      case "expedite_pr": return this.verifyExpedite(root, instanceKey, request.pr as PullRequest | null);
      case "start": {
        const ticket = await this.host("open_ticket", {id}) as Ticket;
        const existing = await read(root, instanceKey).catch(error => {
          if (!missing(error)) throw error;
        });
        if (existing) {
          if (existing.definition.id !== request.type) throw new Unavailable("workflow_exists");
          return publicInstance(existing);
        }
        if (request.type === expedite.id) throw new Invalid("expedite starts through the ticket dispatcher");
        const instance = start(ticket, await definition(definitions, request.type, parse), new Date().toISOString());
        this.active.add(instanceKey);
        await write(root, instanceKey, instance);
        return publicInstance(instance);
      }
      case "show": return publicInstance(await read(root, instanceKey));
      case "work": {
        const op = operation(request.params);
        const current = await read(root, instanceKey);
        if (current.fast_lane) throw new Invalid("expedite work is recorded by the ticket dispatcher");
        const instance = change(current, op, new Date().toISOString());
        this.active.add(instanceKey);
        await write(root, instanceKey, instance);
        const projected = publicInstance(instance);
        return op.op === "claim"
          ? {instance: projected, lease: instance.attempts.find(attempt => attempt.id === op.attempt)!.lease}
          : projected;
      }
      default: throw new Invalid("unknown workflow request");
    }
  }

  private optionalInstance(root: string, instanceKey: string) {
    return read(root, instanceKey).catch(error => {
      if (!missing(error)) throw error;
    });
  }

  private async dispatchExpedite(root: string, instanceKey: string, request: Record<string, unknown>) {
    const ticket = request.issue as Ticket & Parameters<typeof ineligible>[0];
    const existing = await this.optionalInstance(root, instanceKey);
    const reason = ineligible(ticket);
    if (existing && existing.fast_lane?.mode !== "expedite") return {mode: "normal"};
    if (reason) {
      if (existing) await this.verifyExpedite(root, instanceKey, null, reason);
      return {mode: "normal"};
    }
    const cap = slotCap(request.share as number, request.limit as number);
    if (cap === 0) return {mode: "normal"};

    let running = 0;
    for (const id of request.occupied as string[]) {
      const occupied = key(id);
      if (occupied !== instanceKey && (await this.optionalInstance(root, occupied))?.fast_lane?.mode === "expedite") running++;
    }
    if (running >= cap) return {mode: "held", running, cap};

    if (!existing) {
      const {id, identifier, title, url} = ticket;
      const instance = start({id, identifier, title, url}, expedite, new Date().toISOString());
      instance.fast_lane = {mode: "expedite"};
      await write(root, instanceKey, instance);
      this.active.add(instanceKey);
    }
    return {mode: "expedite", work: expedite.stages[0].work};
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
          const gate = instance.definition.stages.find(stage => stage.id === attempt.stage)!.gate;
          const command_id = await this.host("request", {ticket: instance.ticket, attempt, gate}) as string;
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
        if (event.status === "superseded") {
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
