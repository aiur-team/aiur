import { randomUUID } from "node:crypto";

type Start = { now: number; ttlSeconds: number; repository: string[]; prefix: string };
type Receipt = { phase: "held" | "releasing" | "released" | "expired"; expires_at_ms: number };

function start({ now, ttlSeconds, repository, prefix }: Start) {
  const expires_at_ms = now + ttlSeconds * 1000;
  if (!Number.isSafeInteger(expires_at_ms) || expires_at_ms <= now) throw new Error("Invalid held TTL");

  const id = "held-" + randomUUID();
  const marker = `<!-- aiur:held-conversation:${repository.join("/")}:${id} -->`;
  return {
    id,
    marker,
    expires_at_ms,
    issue: {
      title: "Private agent conversation",
      body: marker,
      labels: [`${prefix}:conversation`],
    },
  };
}

function lifecycle({ now, receipt }: { now: number; receipt: Receipt }) {
  const status = receipt.phase === "held" && now >= receipt.expires_at_ms ? "expired" : receipt.phase;
  const release = { held: "admit", releasing: "retry", released: "noop", expired: "reject" }[status];
  return { status, release };
}

const [operation, input] = process.argv.slice(2);
const payload = JSON.parse(input);
process.stdout.write(JSON.stringify(operation === "start" ? start(payload) : lifecycle(payload)));
