import { createInterface } from "node:readline";
import {
  connectVoiceWire,
  createQueryTokenSocketFactory,
} from "../dist/index.js";

const [base] = process.argv.slice(2);
if (!base) throw new Error("host URL is required");

const page = await fetch(base);
if (!page.ok) throw new Error(`host page returned ${page.status}`);
const html = await page.text();
const token = html.match(/token=(vct1[^`]+)/)?.[1];
if (!token) throw new Error("host did not issue a voice token");

const endpoint = new URL("/voice", base);
endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";

const connection = connectVoiceWire({
  endpoint: endpoint.toString(),
  token,
  socketFactory: createQueryTokenSocketFactory(),
  codec: {
    encodeOutbound: (frame) => JSON.stringify(frame),
    decodeInbound: (data) => {
      if (typeof data !== "string") throw new Error("expected a text frame");
      const frame = JSON.parse(data);
      if (frame.v !== 1 || typeof frame.type !== "string") {
        throw new Error("expected a versioned voice frame");
      }
      return frame;
    },
  },
  events: {
    frame: (frame) => {
      if (frame.type === "state" && frame.state === "listening") console.log("LISTENING");
      if (frame.type === "agent_text") console.log(`TEXT ${frame.text}`);
      if (frame.type === "draft") console.log(`DRAFT ${frame.draft_id}`);
      if (frame.type === "delivery") console.log(`DELIVERY ${frame.status}`);
      if (frame.type === "ended") {
        console.log("ENDED");
        connection.close();
      }
    },
    error: (error) => {
      console.error(`VOICE_CLIENT_ERROR ${error.code}`);
      process.exitCode = 1;
    },
  },
});

connection.send({ v: 1, type: "start", target: "local" });

const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  if (line.startsWith("confirm ")) {
    connection.send({ v: 1, type: "confirm_draft", draft_id: line.slice(8) });
  } else if (line === "end") {
    connection.send({ v: 1, type: "end" });
    input.close();
  }
});
