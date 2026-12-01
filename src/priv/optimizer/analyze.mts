import { flakes, iso, load, metaNotes, metrics, periods, round, time } from "./evidence.mts";
import type { Metric, Row, Window } from "./evidence.mts";

type Input = {
  project: string;
  request: { id: string; cadence: keyof typeof periods; slot: number };
  sources: Record<string, string[]>;
  followups: Row[];
};

const describe = (metric: Metric) => `${metric.value}${metric.units === "%" ? "%" : " " + metric.units} (n=${metric.sample}). ${metric.evidence}`;

const rules = {
  failures: {
    threshold: 20, fraction: 0.25, title: "Check prerequisites before running the most failure-prone build or test command",
    change: "Sample failures in the leading command class. Add a preflight for its most frequent reproducible missing prerequisite.",
    cause: "Repeated failures in one class suggest a shared prerequisite or test setup problem. Confirm the failure signature before choosing the preflight.",
    effort: "One focused investigation and one CI or tooling change.",
    risk: "A preflight may reject valid environments. Test it against successful runs.",
    owner: "Build tooling maintainer"
  },
  stalls: {
    threshold: 20, fraction: 0.25, title: "Add an earlier triage checkpoint for stalled tickets",
    change: "Review stalled tickets for their common dispatch state. Add a checkpoint that assigns an owner when tickets remain in that state.",
    cause: "Stalls recurring across tickets suggest that a handoff is waiting without a clear owner. Confirm the shared state from the affected timelines.",
    effort: "Review one window of tickets and update the team workflow.",
    risk: "Early checkpoints may add noise for work that is moving normally.",
    owner: "Workflow maintainer"
  },
  review: {
    threshold: 60, fraction: 0.25, title: "Test a scheduled review sweep for ready pull requests",
    change: "Start with a review sweep in the longest uncovered reviewer interval. Measure the time from ready to first review.",
    cause: "Repeated waits for a first review suggest a reviewer coverage gap. Check whether waits cluster by time or owner.",
    effort: "One sweep rota and a follow-up measurement.",
    risk: "Scheduling may shift delay to other review queues.",
    owner: "Review lead"
  },
  pressure: {
    threshold: 20, fraction: 0.25, title: "Spread build starts away from recurring queue peaks",
    change: "Find the hours with recurring queue pressure and stagger one non-urgent build group.",
    cause: "Repeated long waits indicate sustained contention for the build gate during the sampled period.",
    effort: "One scheduling adjustment and one observation window.",
    risk: "Moving builds may delay work that depends on their results.",
    owner: "CI maintainer"
  },
  flakes: {
    threshold: 3, fraction: 0.25, title: "Address a shared source of flaky tests",
    change: "Group the recorded flaky tests by fixture and failure condition. Fix the most common shared failure condition if the evidence supports one.",
    cause: "Several flaky-test claims in one window warrant checking for shared fixture, state or timing dependencies.",
    effort: "Triage the current flake records and make one focused repair.",
    risk: "Changing shared fixtures may affect otherwise stable tests.",
    owner: "Test suite maintainer"
  }
} as const;

function recommend(observations: Partial<ReturnType<typeof metrics>>) {
  return (Object.keys(rules) as (keyof typeof rules)[]).flatMap((key) => {
    const baseline = observations[key];
    const rule = rules[key];
    if (!baseline || baseline.sample < 3 || baseline.value < rule.threshold) return [];
    const incidents = key === "failures" ? observations.mostFailedCount : baseline.affected;
    if (incidents !== undefined && incidents < 2) return [];
    const benefit = round(baseline.value * rule.fraction);
    const units = baseline.units === "%" ? "percentage points" : baseline.units;
    return [{
      key, baseline, target: round(baseline.value - benefit),
      title: rule.title, change: rule.change, cause: rule.cause,
      evidence: describe(baseline) + (key === "failures" ? observations.mostFailed ?? "" : ""),
      benefit: `Aim for a reduction of ${benefit} ${units}. Confirm in a later window or an Experiment.`,
      effort: rule.effort, risk: rule.risk, owner: rule.owner
    }];
  });
}

function measure(rec: Row, observed: Partial<ReturnType<typeof metrics>>, window: Window) {
  const item = rec.title;
  const deployed = time(rec.shipped_at);
  if (deployed >= window.to) return [];
  const experiment = rec.experiment;
  if (experiment) {
    const effect = experiment.effect;
    const estimate = Number.isFinite(effect?.estimate) ? ` Estimated effect ${effect.estimate}.` : "";
    return [{
      item, outcome: experiment.status === "insufficient_data" ? "open" : "done",
      note: `Experiment ${experiment.id} classified ${experiment.metric} as ${experiment.status} (${experiment.direction}).${estimate} ${rec.benefit}`
    }];
  }
  const after = observed[rec.key as keyof typeof rules];
  if (deployed > window.from || !after || (rec.key !== "flakes" && after.sample < 3)) {
    return [{ item, outcome: "open", note: "Waiting for a full post-deployment window with at least three comparable observations." }];
  }
  const outcome = after.value <= rec.target ? "Met the target" : "Fell short of the target";
  return [{ item, outcome: "done", note: `${outcome} of ${rec.target} ${after.units}. Baseline ${describe(rec.baseline)} After deployment ${describe(after)} Observational comparison.` }];
}

async function analyze({ project, request, sources, followups }: Input) {
  const window = { from: request.slot - periods[request.cadence], to: request.slot };
  const [telemetry, alerts, overlap, timeline] = await Promise.all(
    [sources.telemetry, sources.alerts, sources.overlap, sources.timeline].map((paths) => load(paths, window))
  );
  const flakeRate = flakes(sources.flakes, window);
  const observed = metrics(telemetry.rows, alerts, window, flakeRate);
  const comparable = telemetry.partial ? { flakes: flakeRate } : observed;
  const recommendations = recommend(comparable);
  const overlaps = overlap.rows.filter((row) => row.repository === project &&
    (row.kind === "feature_overlap" || (row.kind === "work_overlap" && /^(Extend|Fold)/.test(row.action ?? ""))));
  const notes = metaNotes(sources.meta, window);
  const issues = [
    ...recommendations.map(({ evidence, cause, change, benefit, effort, risk, owner }) => ({
      symptom: evidence, cause, fix: `${change} ${benefit} ${effort} ${risk} The ${owner.toLowerCase()} would own the change.`
    })),
    ...Object.values(observed).filter((value): value is Metric => typeof value === "object" && value !== null)
      .map((value) => ({ symptom: describe(value) })),
    ...(telemetry.available ? [{ symptom: `${observed.repeated} tickets with multiple dispatch attempts in retained telemetry.` }] : []),
    ...(alerts.available ? [{ symptom: `${observed.stalledTickets} distinct tickets with stalled alerts in the alert ledger.` }] : []),
    ...(overlap.available ? [{ symptom: `${overlaps.length} findings flagged potential duplicate work.` }] : []),
    ...(timeline.available ? [{ symptom: `${timeline.rows.filter((row) => row.type === "commit").length} base branch commits and ${timeline.rows.filter((row) => row.type === "main_red_start").length} new red intervals in the repository timeline.` }] : []),
    ...(!flakeRate ? [{ symptom: "Flaky-test claims unavailable." }] : [])
  ];
  const unavailable = [
    ["lifecycle and resource telemetry", telemetry], ["stall alerts", alerts], ["overlap findings", overlap], ["repository timeline", timeline]
  ] as const;

  return {
    id: request.id, project, recommendations,
    report: {
      id: new Date().toISOString(),
      window: { from: iso(window.from), to: iso(window.to) },
      verdict: {
        state: recommendations.length || !telemetry.rows.length || telemetry.partial ? "at-risk" : "on-track",
        headline: recommendations.length ? `${recommendations.length} workflow changes proposed for approval.` :
          telemetry.rows.length ? "No workflow change met the available evidence threshold." : "No lifecycle or resource telemetry for this window."
      },
      short: {
        changes: [
          ...unavailable.filter(([, source]) => !source.available || source.partial)
            .map(([label, source]) => `Found ${source.partial ? "partial" : "no"} ${label}.`),
          ...(!notes ? [] : [`${notes} optional hourly meta notes recorded during this window.`])
        ],
        followups: followups.flatMap((rec) => measure(rec, comparable, window))
      },
      questions: recommendations.map(({ title }) => ({
        q: `Approve this workflow change? ${title}`, options: ["no", "yes"], default: "no",
        ifUnanswered: "The workflow continues as configured. Record your approval in Aiur Commands."
      })),
      medium: {
        shipped: timeline.rows.filter((row) => row.type === "tag").slice(-20).map((row) => ({ title: `Tagged ${row.tag}`, state: "merged" })),
        issues
      }
    }
  };
}

const input = JSON.parse(process.argv[2]) as Input;
process.stdout.write(JSON.stringify(await analyze(input)));
