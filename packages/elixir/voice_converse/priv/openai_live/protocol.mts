import { createInterface } from "node:readline";

type Tool = { name: string; description: string; parameters: object };
type Settings = {
  model: string;
  backend_model: string;
  instructions: string;
  greeting: string | null;
  voice: string;
  tools: Tool[];
  silence_ms: number;
};

type Command =
  | { kind: "start"; settings: Settings }
  | { kind: "frame"; frame: string }
  | { kind: "context" | "announce" | "user"; text: string }
  | { kind: "tool"; id: string; result: object };

let silenceMs = 700;
let turn = 0;
let transcript = "";
let turnStart: number | undefined;
let outputTimer: ReturnType<typeof setTimeout> | undefined;
let userTimer: ReturnType<typeof setTimeout> | undefined;
let userTranscript = "";
const pending = new Set<string>();
const seen = new Set<string>();

function relay(kind: string, fields: object = {}) {
  process.stdout.write(JSON.stringify({ kind, ...fields }) + "\n");
}

function wire(...frames: object[]) {
  relay("wire", { frames });
}

function start(settings: Settings) {
  silenceMs = settings.silence_ms;
  wire({
    type: "session.start",
    session: {
      model: settings.model,
      store: false,
      instructions: settings.instructions,
      input: settings.greeting ? [{ type: "message", role: "developer", content: [{ type: "input_text", text: settings.greeting }] }] : [],
      audio: { format: { type: "audio/pcm", rate: 24000 }, output: { voice: settings.voice } },
      delegation: {
        type: "responses",
        responses: {
          model: settings.backend_model,
          instructions: settings.instructions,
          tools: settings.tools.map(tool => ({ ...tool, type: "function", strict: false })),
          parallel_tool_calls: false,
        },
      },
    },
  });
}

function append(type: string, text: string) {
  // One token consumes at least one UTF-8 byte. This upper bound needs no tokenizer.
  let content = text.trim();
  if (Buffer.byteLength(content) > 500) {
    const prefix = Buffer.from(content).subarray(0, 500).toString("utf8").replace(/\uFFFD$/, "");
    const sentences = [...prefix.matchAll(/[.!?](?=\s|$)/gu)];
    const end = sentences.at(-1)?.index;
    content = end === undefined ? prefix.trimEnd() : prefix.slice(0, end + 1);
  }
  if (content) wire({ type, delegation_id: null, content });
}

function finishTurn() {
  relay("final", { turn, text: transcript });
  turn += 1;
  transcript = "";
  turnStart = undefined;
  outputTimer = undefined;
}

function resetSilence() {
  clearTimeout(outputTimer);
  outputTimer = setTimeout(finishTurn, silenceMs);
}

function outputText(text: string, start: number, end: number) {
  turnStart ??= start;
  transcript += text;
  relay("timing", { turn, text, offset_ms: Math.max(0, start - turnStart), duration_ms: Math.max(0, end - start) });
  resetSilence();
}

function inputText(text: string) {
  userTranscript += text;
  clearTimeout(userTimer);
  userTimer = setTimeout(() => {
    relay("user", { text: userTranscript });
    userTranscript = "";
  }, silenceMs);
}

function toolCall(event: Record<string, unknown>) {
  if (event?.type !== "response.output_item.done") return;
  const item = event.item as Record<string, unknown> | undefined;
  if (item?.type !== "function_call" || (item.status !== undefined && item.status !== "completed")) return;
  const { call_id: id, name, arguments: args } = item;
  if (typeof id !== "string" || typeof name !== "string" || typeof args !== "string" || seen.has(id)) return;
  const params = JSON.parse(args);
  if (!params || Array.isArray(params) || typeof params !== "object" || seen.size >= 512) {
    relay("error");
    return;
  }
  seen.add(id);
  pending.add(id);
  relay("tool", { id, name, params });
}

function toolResult(id: string, result: object) {
  if (!pending.delete(id)) return;
  const output = { type: "response.item.create", item: { type: "function_call_output", call_id: id, output: JSON.stringify(result) } };
  wire(...(pending.size ? [output] : [output, { type: "response.create" }]));
}

function server(frame: string) {
  const event = JSON.parse(frame);
  switch (event.type) {
    case "session.started":
      if (typeof event.session?.id === "string") relay("ready", { id: event.session.id });
      break;
    case "session.output_audio.delta":
      if (typeof event.delta === "string") {
        relay("audio", { turn, audio: event.delta });
        resetSilence();
      }
      break;
    case "session.output_transcript.delta":
      if (typeof event.delta === "string" && Number.isSafeInteger(event.start_ms) && Number.isSafeInteger(event.end_ms)) {
        outputText(event.delta, event.start_ms, event.end_ms);
      }
      break;
    case "session.input_transcript.delta":
      if (typeof event.delta === "string") inputText(event.delta);
      break;
    case "response.event":
      toolCall(event.event);
      break;
    case "session.closed":
      if (outputTimer) finishTurn();
      relay("closed", { expired: event.reason === "expired" });
      break;
    case "error":
      relay("error", { code: event.error?.code });
      break;
  }
}

function handle(command: Command) {
  switch (command.kind) {
    case "start": start(command.settings); break;
    case "frame": server(command.frame); break;
    case "context": append("session.thinking.append", command.text); break;
    case "announce": append("session.commentary.append", command.text); break;
    case "tool": toolResult(command.id, command.result); break;
    case "user":
      wire({
        type: "response.item.create",
        item: { type: "message", role: "user", content: [{ type: "input_text", text: command.text }] },
      }, ...(!pending.size ? [{ type: "response.create" }] : []));
      break;
  }
}

process.stdout.on("error", () => process.exit(1));

const input = createInterface({ input: process.stdin });
input.on("line", line => {
  try {
    handle(JSON.parse(line));
  } catch {
    relay("error");
  }
});
input.on("close", () => {
  clearTimeout(outputTimer);
  clearTimeout(userTimer);
});
