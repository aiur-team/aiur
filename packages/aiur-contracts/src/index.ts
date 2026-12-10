export type * from "./events.generated.js";
export type * from "./outbound-events.generated.js";
export type * from "./command.generated.js";
export { dismissCommand, type CommandDismissRequest } from "./command-dismiss.js";
export type * from "./generated.js";
export type * from "./agents.generated.js";
export type * from "./capacity.generated.js";
export type * from "./usage-accounting.generated.js";
export type * from "./status.generated.js";
export type * from "./ticket-progress.generated.js";
export type StatusContract =
  | import("./status.generated.js").StatusResponseContract
  | import("./ticket-progress.generated.js").TicketProgress;
export type * from "./spend-cap.generated.js";
export type * from "./build-order.generated.js";
export type {
  OutboundEvent,
  OutboundEventEnvelope,
  TicketCancelResultEvent,
  TicketLifecycleChangedEvent,
  TicketProgressChangedEvent,
  TicketSpendCapReachedEvent,
  TicketUsageChangedEvent,
} from "./outbound-events.generated.js";
export type * from "./voice-converse.generated.js";

export const KNOWN_CAPABILITY_IDS = [
  "identity",
  "api.http",
  "orchestration",
  "instance.status",
  "agents.run",
  "agents.message",
  "commands.read",
  "commands.answer",
  "commands.supervisor_api",
  "build_orders",
  "build_orders.progress",
  "build_queue",
  "build_queue.build_order_source",
  "conversations.read",
  "conversations.anchors",
  "executor.wakes",
  "executor.conversation",
  "executor.background_agents",
  "events.export",
  "experiments",
  "experiments.metric_packs",
  "listener_modes",
  "voice.stt",
  "voice.tts",
  "voice.conversation",
  "streamdeck",
  "webhook_ingress",
  "remote_control",
  "pairing",
  "push",
  "runtime.crypto",
  "tracker.github",
  "tracker.linear",
  "accounting.meters",
  "merge_policy"
] as const;

export const KNOWN_CAPABILITY_ID_PATTERNS = [/^harness\.[a-z0-9_]+\.native_question$/] as const;

export const CAPABILITY_REASONS = [
  "not_installed",
  "not_configured",
  "disabled",
  "not_running",
  "unsupported_tracker",
  "executor_absent",
  "executor_not_managed",
  "snapshot_stale",
  "snapshot_unpublished",
  "instance_key_missing",
  "instance_key_invalid",
  "identity_unreadable",
  "journal_corrupt",
  "store_unavailable",
  "writes_paused",
  "spec_invalid",
  "dependency_unavailable",
  "unknown"
] as const;
