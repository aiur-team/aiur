import {createInterface} from "node:readline";
import {Invalid} from "./definition.mts";
import {WorkflowService} from "./service.mts";
import type {Settings} from "./service.mts";
import {missing, Unavailable} from "./store.mts";
import {evaluateReviewPolicy} from "./review_policy.mts";
import type {ReviewPolicyRequest} from "./review_policy.mts";
import {evaluateOperatorHolds} from "./operator_hold.mts";
import type {OperatorHoldRequest} from "./operator_hold.mts";

const settings: Settings = JSON.parse(process.argv[2]);
const lines = createInterface({input: process.stdin, crlfDelay: Infinity});
const send = (message: object) => process.stdout.write(JSON.stringify(message) + "\n");

let callback: {resolve: (value: unknown) => void; reject: (reason: Error) => void} | undefined;
const service = new WorkflowService(settings, (op, args) => new Promise((resolve, reject) => {
  callback = {resolve, reject};
  send({host: {op, ...args}});
}));

async function serve(message: {id: string; request: Record<string, unknown>}) {
  try {
    send({id: message.id, ok: await service.call(message.request)});
  } catch (error) {
    const code = error instanceof Invalid ? "invalid_workflow"
      : error instanceof Unavailable ? error.code
      : missing(error) ? "not_found" : "workflow_engine_unavailable";
    send({id: message.id, error: code, detail: error instanceof Invalid ? error.message : undefined});
  }
}

let queue = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;
function tick() {
  queue = queue.then(() => service.reconcile()).catch(error => {
    console.error(`Workflow recovery deferred (${error instanceof Error ? error.name : "unknown"})`);
  }).then(() => {
    if (settings.interval) timer = setTimeout(tick, settings.interval);
  });
}

if (settings.interval) tick();
lines.on("line", line => {
  const message = JSON.parse(line);
  if ("host_reply" in message) {
    const current = callback;
    callback = undefined;
    if (message.error) current?.reject(new Unavailable(message.error));
    else current?.resolve(message.host_reply);
  } else if (message.request?.op === "operator_hold.evaluate") {
    try {
      send({id: message.id, ok: evaluateOperatorHolds(message.request as OperatorHoldRequest)});
    } catch {
      send({id: message.id, error: "operator_hold_policy_unavailable"});
    }
  } else if (typeof message.request?.op === "string" && message.request.op.startsWith("review_policy.")) {
    // These pure decisions never use the workflow lock or call the daemon back.
    try {
      send({id: message.id, ok: evaluateReviewPolicy(message.request as ReviewPolicyRequest)});
    } catch {
      send({id: message.id, error: "review_policy_unavailable"});
    }
  } else {
    // State mutations and host callbacks share a single serial queue per project.
    queue = queue.then(() => serve(message));
  }
});
lines.once("close", () => {
  if (timer) clearTimeout(timer);
  process.exit(0);
});
