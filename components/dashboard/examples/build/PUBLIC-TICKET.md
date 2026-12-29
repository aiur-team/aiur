# A sample conversation in a public Build ticket

Open an issue in the public Aiur V1 board. **Public plan** shows its saved status and linked pull requests. **Open ticket** opens that issue on GitHub. A merged pull request can sit beside a blocker. Sending a sample reply never changes either.

**Conversation** shows a fictional exchange. For example, #9064 follows a Runner disconnect and #9112 compares two reads in an isolated workspace. Scroll up to the start of the excerpt. The fade scrolls with the marker and leaves the messages readable. The [installed reader](TICKET.md) keeps your place as new replies arrive. Choose **New messages** to return to the latest one.

Press Enter to try a reply or Shift+Enter for another line. The reply, scripted answer and simulated consumption receipt live only in this tab. Reopening the same ticket restores the draft. A new ticket generation, viewer or grant starts fresh. Access ending or reloading the page clears local messages and drafts. Each conversation keeps the most recent eight exchanges, with a 600-character limit per reply. A gap indicates trimmed history.

## Connect the example

Load the installed Build and Build ticket styles, then [public-ticket.css](public-ticket.css) under `body.public-build`. Set `host.ticket` to [publicTicket](public-ticket.ts) with the reviewed public rows, the host clock in milliseconds and the same access signal as Build. Abort it before changing viewer or board. Build supplies the current selection, scoped viewer, opaque ticket generation and native dismissal.

- Use project `Aiur V1`, repository `aiur-team/aiur` and the issue number as canonical decimal text. Supply only the public projection. The reader builds GitHub links from positive, safe integer issue and pull request numbers. A supplied PR owner number must match the selected issue.
- The optional fourth argument returns Fleet's sample percentage for a ticket number. A whole percentage from 0 to 100 pins that sample for the visit. The host can advance it between openings. Otherwise the sample goes from 85% to 100% after the first local reply. **Timeline** shows the steps. The public completion percentage always comes from the plan.
- Bundle the two example modules with the installed `@aiur/dashboard/build-ticket` and `@aiur/dashboard/build-ticket-chat` entries. Their peers provide Ticket Details and Conversation Widget. This example adds no package export. The host supplies no inbox, message transport, telemetry or tracker client.

## Offline checks

Run the source case with Node 24 and Chromium. For a packed check, use a clean [offline Build consumer](README.md#offline-browser-check) containing Dashboard, Ticket Details and Conversation Widget. The second command takes its absolute path.

```sh
node --test components/dashboard/examples/build/public-ticket.test.ts
AIUR_DASHBOARD_CONSUMER="$consumer" node --conditions=import --test components/dashboard/examples/build/public-ticket.test.ts
node components/verify/tools/check.mts 9244
```

The [browser fixture](public-ticket.test.ts) simulates the board selection and phone keyboard. It checks the actual dialog, composer and reading position at 320, 390 and 1440 pixels. It captures explicit issue navigation locally and blocks unexpected requests. A separate probe checks the interceptor. BO-48 models the access boundary and passive reads. Live delivery, physical keyboards and the hosted board remain outside this example. [#9282](https://github.com/aiur-team/aiur/issues/9282) tracks live-host evidence.
