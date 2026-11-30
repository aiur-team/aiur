import {createInterface} from "node:readline";
import {change, start} from "./engine.mts";
import {Invalid, validate} from "./definition.mts";

const lines = createInterface({input: process.stdin});
for await (const line of lines) {
  try {
    const input = JSON.parse(line);
    const result = input.op === "validate" ? validate(input.definition)
      : input.op === "start" ? start(input.ticket, input.definition, input.now)
      : change(input.instance, input.operation, input.now);
    process.stdout.write(JSON.stringify({ok: result}));
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    process.stdout.write(JSON.stringify({error: error.message}));
  }
  break;
}
process.stdin.destroy();
