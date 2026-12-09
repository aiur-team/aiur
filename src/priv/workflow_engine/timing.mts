import {Invalid} from "./definition.mts";
import type {Instance} from "./engine.mts";

export type RequestRef = {conversation_id: string; pos: number};
export type Artifact = {ref: string; captured_at: string};

export function requestRef(value: unknown): RequestRef {
  const {conversation_id, pos} = (value ?? {}) as Partial<RequestRef>;
  if (typeof conversation_id !== "string" || !/^(conv_[a-z2-7]{26}|vc_[A-Za-z0-9_-]{22})$/.test(conversation_id) ||
      typeof pos !== "number" || !Number.isSafeInteger(pos) || pos < 1) {
    throw new Invalid("request_ref requires a conversation_id and positive pos");
  }
  return {conversation_id, pos};
}

export function interpretation(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || Buffer.byteLength(value) > 16_000) {
    throw new Invalid("interpretation must be null or text of at most 16 KB");
  }
  return value;
}

export function artifacts(values: unknown, now: string): Artifact[] {
  if (values === undefined) return [];
  if (!Array.isArray(values)) throw new Invalid("artifacts must be a list");
  return values.map(value => {
    const {ref, captured_at} = (value ?? {}) as Partial<Artifact>;
    if (typeof ref !== "string" || !ref.trim() || typeof captured_at !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(captured_at) ||
        duration(captured_at, now) === null) {
      throw new Invalid("an artifact requires a reference and an ISO 8601 capture time no later than completion");
    }
    return {ref, captured_at};
  });
}

export function duration(from: string, to: string): number | null {
  const elapsed = Date.parse(to) - Date.parse(from);
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null;
}

/** True once every stage that applies to this instance has a completed current attempt. */
export function finished(instance: Instance): boolean {
  const skipped = new Set(instance.skipped ?? []);
  return instance.definition.stages.every(stage =>
    skipped.has(stage.id) || instance.attempts.findLast(attempt => attempt.id === instance.current[stage.id])?.status === "completed");
}

export function timing(instance: Instance, now: string) {
  const gates = new Set(instance.definition.stages.filter(stage => stage.gate).map(stage => stage.id));
  const current = instance.attempts.filter(attempt => instance.current[attempt.stage] === attempt.id);
  const finished_at = finished(instance) ? current.map(attempt => attempt.exited_at!).sort().at(-1)! : null;

  return {
    instance_id: instance.ticket.id, workflow: instance.definition.id, revision: instance.revision,
    observed_at: now, request_ref: instance.request_ref ?? null, request_at: instance.request_at ?? null,
    finished_at, lead_time_ms: instance.request_at ? duration(instance.request_at, finished_at ?? now) : null,
    attempts: instance.attempts.map(attempt => {
      const {id, stage, lane, round, status, entered_at, exited_at, command_id, action_id} = attempt;
      const wait_end = attempt.wait_ended_at ?? (status === "superseded" ? exited_at : undefined);
      const wait_as_of = wait_end ?? (exited_at ? undefined : now);
      return {
        attempt: id, stage, lane, round, status, entered_at, exited_at: exited_at ?? null,
        duration_ms: duration(entered_at, exited_at ?? now),
        wait: gates.has(stage) ? {
          cause: "command_gate", started_at: entered_at, ended_at: wait_end ?? null,
          duration_ms: wait_as_of ? duration(entered_at, wait_as_of) : null,
          command_id: command_id ?? null, action_id: action_id ?? null,
        } : null,
        artifacts: (attempt.artifacts ?? []).map(artifact => ({...artifact, stage})),
      };
    }),
  };
}
