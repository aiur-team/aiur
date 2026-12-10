import { createHash } from "node:crypto";

type Trigger = { name: string; schedule: "hourly" | "daily" | "weekly" | null; event: string | null };
type Signal = { now: number } | { topic: string; id: string };

const hour = 3_600_000;
const day = 24 * hour;
const periods = { hourly: hour, daily: day, weekly: 7 * day };
const monday = 4 * day; // 1970-01-05T00:00:00Z

function occurrence(trigger: Trigger, signal: Signal): [string, number | string] | undefined {
  if ("topic" in signal) {
    if (trigger.event === signal.topic) return [signal.topic, signal.id];
  } else if (trigger.schedule) {
    const period = periods[trigger.schedule];
    const offset = trigger.schedule === "weekly" ? monday : 0;
    const start = Math.floor((signal.now - offset) / period) * period + offset;
    return [trigger.schedule, start];
  }
}

function plan(triggers: Trigger[], signal: Signal) {
  return triggers.flatMap((trigger) => {
    const window = occurrence(trigger, signal);
    if (window === undefined) return [];

    const key = createHash("sha256")
      .update(JSON.stringify([trigger.name, ...window]))
      .digest("hex");

    return [{ name: trigger.name, occurrence: window, id: `aiur-trigger:${key}` }];
  });
}

const [triggers, signal] = process.argv.slice(2);
process.stdout.write(JSON.stringify(plan(JSON.parse(triggers), JSON.parse(signal))));
