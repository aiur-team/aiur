import { createInterface } from "node:readline";

type Entry = {
  model?: string;
  id?: string;
  modelId?: string;
  isDefault?: boolean;
  defaultReasoningEffort?: string;
  supportedReasoningEfforts?: { reasoningEffort?: string }[];
  variants?: string[] | "unknown";
};

type Input = { backend: string; model: string | null; models: Entry[]; backendEfforts: string[] };

function resolve({ backend, model, models, backendEfforts }: Input) {
  const selected = models.find((entry) => model ? entry.model === model || entry.id === model || entry.modelId === model : entry.isDefault === true);
  if (!selected) return { error: "effort_metadata_unavailable" };

  const advertised = backend === "muse" ? selected.variants : selected.supportedReasoningEfforts?.map((entry) => entry.reasoningEffort);
  if (!Array.isArray(advertised)) return { error: "effort_metadata_unavailable" };
  const efforts = advertised
    .filter((value): value is string => typeof value === "string" && backendEfforts.includes(value));
  const defaultEffort = selected.defaultReasoningEffort;
  return {
    model: selected.model || selected.id || selected.modelId || null,
    efforts: [...new Set(efforts)],
    default_effort: defaultEffort && efforts.includes(defaultEffort) ? defaultEffort : null,
  };
}

const lines = createInterface({ input: process.stdin });
lines.once("line", (line) => {
  lines.close();
  process.stdin.destroy();
  process.stdout.write(JSON.stringify(resolve(JSON.parse(line) as Input)));
});
