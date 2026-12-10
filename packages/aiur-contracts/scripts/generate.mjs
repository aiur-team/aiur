import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compile } from 'json-schema-to-typescript';

const cwd = fileURLToPath(new URL('../schemas/', import.meta.url));
const outputs = [
  {
    name: 'EventsContract',
    target: new URL('../src/events.generated.ts', import.meta.url),
    refs: ['events.v1.schema.json', 'events-catalog.v1.schema.json'],
  },
  {
    name: 'CommandContract',
    target: new URL('../src/command.generated.ts', import.meta.url),
    refs: ['command.v2.schema.json'],
  },
  {
    name: 'WireContract',
    target: new URL('../src/generated.ts', import.meta.url),
    refs: ['capabilities.v1.schema.json', 'capability-error.v1.schema.json'],
  },
  {
    name: 'AgentsContract',
    target: new URL('../src/agents.generated.ts', import.meta.url),
    refs: ['agents.v1.schema.json'],
  },
  {
    name: 'CapacityContract',
    target: new URL('../src/capacity.generated.ts', import.meta.url),
    refs: ['capacity.v1.schema.json'],
  },
  {
    name: 'UsageAccountingContract',
    target: new URL('../src/usage-accounting.generated.ts', import.meta.url),
    refs: ['usage-accounting.v1.schema.json'],
  },
  {
    name: 'StatusResponseContract',
    target: new URL('../src/status.generated.ts', import.meta.url),
    refs: [
      'status.v1.schema.json',
      'ticket.v1.schema.json',
      'ticket-cancel.v1.schema.json',
      'ticket-usage.v1.schema.json',
    ],
  },
  {
    name: 'TicketProgressContract',
    target: new URL('../src/ticket-progress.generated.ts', import.meta.url),
    refs: ['ticket-progress.v1.schema.json'],
  },
  {
    name: 'OutboundEvent',
    target: new URL('../src/outbound-events.generated.ts', import.meta.url),
    refs: [
      'ticket-lifecycle-event.v1.schema.json',
      'ticket-progress-event.v1.schema.json',
      'ticket-usage-event.v1.schema.json',
      'ticket-spend-cap-reached-event.v1.schema.json',
      'ticket-cancel-result-event.v1.schema.json',
      'ticket-decision-event.v1.schema.json',
    ],
    ignoreMinAndMaxItems: true,
  },
  {
    name: 'BuildOrderContract',
    target: new URL('../src/build-order.generated.ts', import.meta.url),
    refs: ['build-order.v1.schema.json'],
  },
  {
    name: 'TicketSpendCapContract',
    target: new URL('../src/spend-cap.generated.ts', import.meta.url),
    refs: [
      'ticket-spend-cap.v1.schema.json',
      'ticket-spend-cap-reached.v1.schema.json',
    ],
  },
  {
    name: 'VoiceConverseContract',
    target: new URL('../src/voice-converse.generated.ts', import.meta.url),
    refs: ['voice-converse.v1.schema.json'],
  },
];

for (const output of outputs) {
  const generated = await compile({
    title: output.name,
    oneOf: output.refs.map(($ref) => ({ $ref })),
  }, output.name, { cwd, ignoreMinAndMaxItems: output.ignoreMinAndMaxItems === true });

  if (process.argv.includes('--check')) {
    if (await readFile(output.target, 'utf8') !== generated) {
      throw new Error('Generated types are stale; run npm run generate');
    }
  } else {
    await writeFile(output.target, generated);
  }
}
