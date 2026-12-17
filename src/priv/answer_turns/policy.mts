// Answer-turn policy: admission, the per-turn budget fence, settlement and reply parsing.
// Money is integer nano-USD so a fence never rounds in the caller's disfavor.

type Turn = { request_id: string; fingerprint: string; status: "pending" | "answered" | "failed" };
type Thread = { scope: string; turns: Turn[] } | null;
type Reservation = { scope: string; thread_ref: string; request_id: string } | null;
type Admit = { scope: string; thread_ref: string; request_id: string; fingerprint: string; thread: Thread; reservation: Reservation };
type Prices = { input: string; output: string; token_unit: number };
type Fence = { amount: string; input_bytes: number; prices: Prices; max_output_tokens: number; min_output_tokens: number };
type Usage = Record<string, unknown> | null;

const NANO = 9;

function admit({ scope, thread_ref, request_id, fingerprint, thread, reservation }: Admit) {
  if (thread && thread.scope !== scope) return { decision: "not_found" };
  const prior = thread?.turns.find((turn) => turn.request_id === request_id);
  if (prior) return { decision: prior.fingerprint === fingerprint ? "replay" : "request_conflict" };
  // A reservation index written before a lost turn write belongs to this same request: admit it again.
  const own = reservation && reservation.scope === scope && reservation.thread_ref === thread_ref && reservation.request_id === request_id;
  if (reservation && !own) return { decision: "reservation_used" };
  if (thread?.turns.some((turn) => turn.status === "pending")) return { decision: "turn_in_progress" };
  return { decision: "start" };
}

function fence({ amount, input_bytes, prices, max_output_tokens, min_output_tokens }: Fence) {
  const unit = BigInt(prices.token_unit);
  const output = nano(prices.output);
  // A byte-level tokenizer never emits more tokens than input bytes, so bytes bound the input charge.
  const inputCost = ceilDiv(BigInt(input_bytes) * nano(prices.input), unit);
  const left = nano(amount) - inputCost;
  const affordable = output === 0n ? BigInt(max_output_tokens) : (left * unit) / output;
  const cap = left < 0n ? 0n : affordable < BigInt(max_output_tokens) ? affordable : BigInt(max_output_tokens);
  if (cap < BigInt(min_output_tokens)) return { decision: "budget_exhausted" };
  const worst = inputCost + ceilDiv(cap * output, unit);
  return { decision: "start", max_output_tokens: Number(cap), worst_case_amount: format(worst) };
}

function settle({ usage, prices, worst_case_amount }: { usage: Usage; prices: Prices; worst_case_amount: string }) {
  const input = count(usage, "prompt_tokens", "input_tokens");
  const output = count(usage, "completion_tokens", "output_tokens");
  if (input === null || output === null) return { spent_amount: worst_case_amount, coverage: "worst_case" };
  const unit = BigInt(prices.token_unit);
  const spent = ceilDiv(BigInt(input) * nano(prices.input), unit) + ceilDiv(BigInt(output) * nano(prices.output), unit);
  return { spent_amount: format(spent), coverage: "provider_reported", input_tokens: input, output_tokens: output };
}

function reply({ text }: { text: string }) {
  const match = /\n?```aiur-proposal[ \t]*\n([\s\S]*?)\n```\s*$/.exec(text);
  if (!match) return { text, proposal: null };
  try {
    const proposal = JSON.parse(match[1]);
    if (proposal === null || typeof proposal !== "object" || Array.isArray(proposal)) return { text, proposal: null };
    return { text: text.slice(0, match.index).trimEnd(), proposal };
  } catch {
    return { text, proposal: null };
  }
}

function count(usage: Usage, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = usage?.[key];
    if (Number.isSafeInteger(value) && (value as number) >= 0) return value as number;
  }
  return null;
}

function nano(value: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(value);
  if (!match) throw new Error("Invalid decimal amount");
  return BigInt(match[1]) * 10n ** BigInt(NANO) + BigInt((match[2] ?? "").padEnd(NANO, "0"));
}

function format(value: bigint): string {
  const whole = value / 10n ** BigInt(NANO);
  const fraction = (value % 10n ** BigInt(NANO)).toString().padStart(NANO, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

const operations: Record<string, (input: never) => unknown> = { admit, fence, settle, reply };
const [operation, input] = process.argv.slice(2);
process.stdout.write(JSON.stringify(operations[operation](JSON.parse(input) as never)));
