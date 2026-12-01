// Regenerate with: node scripts/ticket-input-policy.ts > src/priv/ticket_input_policy.json
// The daemon embeds the decision table, so receiving GitHub events needs no Node runtime.
type Action = "lookup" | "ignore" | "queue" | "poll" | "rework";
const states = ["todo", "in-progress", "rework", "ci-wait", "human-review", "other"] as const;
const contexts = ["live", "queue_only", "ready"] as const;
type TicketState = (typeof states)[number];
type Context = (typeof contexts)[number];

function route(state: TicketState, context: Context): Action {
  const parked = state === "ci-wait" || state === "human-review";
  if (context === "live") return parked || state === "other" ? "lookup" : "queue";
  if (state === "other") return "ignore";
  if (context !== "ready") return "queue";
  if (parked) return "rework";
  return "poll";
}

const actions = Object.fromEntries(
  contexts.map((context) => [
    context,
    Object.fromEntries(states.map((state) => [state, route(state, context)])),
  ]),
);

process.stdout.write(JSON.stringify(actions, null, 2) + "\n");
