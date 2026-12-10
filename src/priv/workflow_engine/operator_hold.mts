const HOUR_MS = 60 * 60 * 1000;

type Event = {
  event?: string;
  type?: string;
  label?: { name?: string };
  actor?: { login?: string };
  created_at?: string;
  id?: string;
};

export type OperatorHoldRequest = {
  now: number;
  labels: string[];
  events: Event[];
};

export function evaluateOperatorHolds({ now, labels, events }: OperatorHoldRequest) {
  return labels.flatMap(label => {
    const latest = latestMarkerEvent(label, events);
    if (!latest || latest.action !== "labeled" || latest.time > now || !latest.actor) return [];

    const expiry = latest.time + 24 * HOUR_MS;
    const action = now >= expiry ? "expire" : now >= expiry - HOUR_MS ? "remind" : "wait";
    return [{
      label,
      event_id: latest.id.toString(),
      actor: latest.actor,
      expires_at: new Date(expiry).toISOString(),
      action,
    }];
  });
}

function latestMarkerEvent(label: string, events: Event[]) {
  let latest: { time: number; id: bigint; action: string; actor: string | undefined } | undefined;
  for (const event of events) {
    const action = event.event ?? event.type;
    if (event.label?.name?.toLowerCase() !== label.toLowerCase() || (action !== "labeled" && action !== "unlabeled")) continue;

    const time = Date.parse(event.created_at ?? "");
    if (!Number.isFinite(time) || !event.id || !/^[1-9][0-9]*$/.test(event.id)) return undefined;

    const id = BigInt(event.id);
    if (!latest || time > latest.time || (time === latest.time && id > latest.id)) {
      latest = { time, id, action, actor: event.actor?.login };
    }
  }
  return latest;
}
