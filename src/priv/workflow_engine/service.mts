import {Invalid} from "./definition.mts";
import {change, start} from "./engine.mts";
import type {Instance, Operation, Ticket, Answer} from "./engine.mts";
import {definition, files, key, missing, read, ticketId, Unavailable, write} from "./store.mts";
import {interpretation, requestRef, timing} from "./timing.mts";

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
  const {op, attempt, token, output = null, artifacts} = params as Record<string, unknown>;
  if ((op !== "claim" && op !== "complete") || typeof attempt !== "string" || Buffer.byteLength(attempt) !== 36) {
    throw new Invalid("expected claim or complete for an attempt");
  }
  if (op === "claim" && token == null) return {op, attempt};
  if (typeof token !== "string" || Buffer.byteLength(token) !== 36) throw new Invalid("invalid stage lease token");
  if (Buffer.byteLength(JSON.stringify(output)) > 64_000) throw new Invalid("stage output exceeds 64 KB");
  if (artifacts !== undefined && Buffer.byteLength(JSON.stringify(artifacts)) > 64_000) throw new Invalid("stage artifacts exceed 64 KB");
  return op === "claim" ? {op, attempt, token} : {op, attempt, token, output, artifacts};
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
      const types = [];
      for (const name of await files(definitions, ".yaml")) {
        types.push(await definition(definitions, name.slice(0, -5), parse));
      }
      return types;
    }
    if (request.op === "reconcile") return this.reconcile();
    if (!root) throw new Unavailable("workflow_state_unavailable");

    const id = ticketId(request.ticket);
    const instanceKey = key(id);
    switch (request.op) {
      case "start": {
        const ticket = await this.host("open_ticket", {id}) as Ticket;
        const existing = await read(root, instanceKey).catch(error => {
          if (!missing(error)) throw error;
        });
        if (existing) {
          if (existing.definition.id !== request.type) throw new Unavailable("workflow_exists");
          return publicInstance(existing);
        }
        const instance = start(ticket, await definition(definitions, request.type, parse), new Date().toISOString());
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
      case "work": {
        const op = operation(request.params);
        const instance = change(await read(root, instanceKey), op, new Date().toISOString());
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
