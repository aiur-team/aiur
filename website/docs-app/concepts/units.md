# Units

A Unit is one agent run working one ticket while it is active, paused, or waiting.

Use `aiur units` to inspect the fleet. The former dashboard Units board has
been retired; `/units` redirects permanently to `/`, preserving its query.
The [Build page](/concepts/build-history) is the dashboard home.

Paused agents remain listed. Only pauses that reserve capacity count as occupied
slots; operator-decision and provider usage-limit waits release their slots while
they wait. Other paused workers release their reservations after 30 minutes.
A resume that waits for capacity takes priority over new work.
`aiur status` reports the count and age of current reservations.

Fleet occupancy counts active entries, plus paused entries whose pause reason
reserves a slot. One exception: an entry whose worker was lost (for example in
a restart) while operator input is fenced for it does not occupy capacity.
Status shows such a row as `waiting: undeliverable input (N items)`.

After two minutes such a fence is released with an attention, and the ticket is
redispatched with that input queued first for the new session. A replacement
worker that is still starting keeps its slot for up to two minutes.

Use `aiur set max-agents <n>` to adjust fleet capacity and
`aiur --todo <ticket-id>` to queue a ticket. The retired board's routing preview,
Add an agent panel and run-summary strip are no longer dashboard controls.

Worker conversation voice controls and the Executor prototype remain available
from **Settings → Talk to Executor** (`/voice`). Open a ticket on Build to read its conversation or
send a message.

The CLI supports `--scope live|unfinished|all|none` and repeated `--condition`
filters. Context occupancy and Aiur orchestration turns remain separate from
cumulative token usage. Missing or unsupported measurements remain unavailable.

Dictation on the retained voice surface stops at the five-minute session limit
with an explanation and keeps the text for review.

See the [CLI reference](/reference/cli) for inspection and control commands.
