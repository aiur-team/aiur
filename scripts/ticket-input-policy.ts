// Regenerate with: node scripts/ticket-input-policy.ts > src/priv/ticket_input_policy.json
// The daemon reads the compiled table so receiving GitHub events needs no Node runtime.
type Action = "queue" | "rework";
type TicketState = "todo" | "in-progress" | "rework" | "ci-wait" | "human-review";

const actions = {
  todo: "queue",
  "in-progress": "queue",
  rework: "queue",
  "ci-wait": "rework",
  "human-review": "rework",
} satisfies Record<TicketState, Action>;

process.stdout.write(JSON.stringify(actions, null, 2) + "\n");
