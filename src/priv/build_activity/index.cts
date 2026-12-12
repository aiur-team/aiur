const { createInterface } = require('node:readline');
const { project } = require('./projection.cts');
const { projectGraph } = require('./graph.cts');

// A BEAM port sends one newline-delimited request and waits for one answer.
createInterface({ input: process.stdin }).once('line', (line: string) => {
  let reply;
  try {
    const input = JSON.parse(line);
    reply = input.kind === 'graph' ? projectGraph(input) : project(input);
  } catch {
    reply = { error: 'invalid_request' };
  }
  process.stdout.write(JSON.stringify(reply), () => process.exit(0));
});
