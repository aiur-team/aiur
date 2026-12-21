# Documentation cards · Review brief

**Requested direction, 2026-12-21.** Keep the concise homepage diagrams. Review all 44 documentation cards for a distinct, deeper explanation of how each group works. Runner is the first worked example. This cross-component note came from the [Runner discussion](runner.md#review-33). Neither component has been signed off.

## What prompted this

The reviewer could understand the homepage diagram at a glance. Opening the docs showed the same illustration, leaving them to decipher implementation units to work out when an agent actually starts, who controls it and what happens after a disconnect. They suspect the pattern repeats across the documentation. They asked for a lifecycle or UML-style decision flow plus an explanation of the parts and their interfaces.

**Evidence.** In main’s `website/public/directory.json`, the Runner group diagram and V1’s BO-01 guide diagram both show Prompt, Agent, Workspace, Progress, Your app, Output, Summary and Exit status. The reviewer observed duplication in the rendered site. The preview required authorization during this review, so duplication across every page remains a hypothesis to check.

## What each surface should answer

| Surface | Reader question | Direction |
| --- | --- | --- |
| Homepage card | What does this do for me? | Preserve the short example and visual summary. |
| Group docs card | What happens when I use it? | Trace one concrete request through the parts, decisions and recovery paths. Mark independent entry points and optional integrations. |
| Tool guide | How does my application interact with this part? | Name the inputs, outputs, owner of durable state, permission checks and failure behavior. Link to the relevant operation and evidence. |

Use the diagram that best explains the component. A decision flow suits Runner. A read-only tool may need only a sequence showing where its evidence comes from and what happens when it is stale. Keep the explanation readable without source-code knowledge. Distinguish proposed behavior, modeled guarantees and verified behavior.

## Runner example

**Keep** `/#component/group-runner`. **Expand** `/docs/?group=runner#component-detail`. Link `/docs/components/group-runner` and `/docs/components/capability-routing`. The following is an illustrative design sketch for the researcher. It does not mandate additional runtime states.

A caller wants a failing test reproduced. It can first ask whether this session has the required tools. That check alone must never start a worker.

```mermaid
flowchart TD
    A["Caller requests a task or access check"] --> B{"Check access only?"}
    B -->|Yes| C["Capability Routing inspects this session"]
    C --> D["Report support, missing access or uncertainty. No launch"]
    B -->|Run| E["Runner reserves the request key and intent"]
    E --> F{"Reservation result"}
    F -->|Changed intent| G["Conflict. Do not launch"]
    F -->|Existing attempt| H["Read the original attempt"]
    F -->|New| I{"Direct or coordinated?"}
    I -->|Direct| J["Use local record"]
    I -->|Coordinated| K["Inspect shared ownership and holds"]
    J --> L{"All applicable checks pass, including ownership and holds?"}
    K --> L
    L -->|No| M["Explain the missing requirement. No start"]
    L -->|Yes| N["Bind approved inputs and start once via provider adapter"]
    N -->|Reply lost| H
    N -->|Confirmed| O["Follow progress from saved position"]
    H -->|First launch still authorized and never submitted| I
    H -->|Confirmed start| O
    H -->|Still uncertain| P["Keep original key. Withhold duplicate launch"]
    H -->|Already finished| Q["Retrieve output, answer and exit separately"]
    O -->|Finished| Q
    O -->|Disconnected| H
    Q --> R["Caller verifies the promised report"]
```

**How the pieces connect**

- **Capability Routing (BO-20)** can inspect an operation independently. A positive result does not authorize spending or create a run.
- **Reservation (BO-01, attempt.ts)** returns an attempt ID before provider selection. Repeating the same reservation starts zero workers. For a reserved but unstarted attempt, distinguish the authorized first launch from an uncertain prior submission.
- **Session (session.ts)** binds the selected account, workspace revision, deadline and tools. Check current host and budget grants. Confirm required instructions before the first turn. The provider runs the agent loop. Direct calls require no ticket.
- **Recovery (recovery.ts)** uses the original key and last observed event to catch up. An empty lookup can precede a delayed start. A cancellation request alone cannot establish that the worker and its tools stopped.
- **Outside Runner** Work Claims guards coordinated ownership, Spend Limits reserves budget and Ticket Handling tracks delivery. A clean exit with a missing report leaves the requested outcome unverified.

## Review checks and sources

1. Ask a reader to trace an access check, an ordinary launch and a lost reply without opening the spec. Can they explain which path launches zero workers and why a retry cannot silently start another?
2. Verify the homepage remains concise and each docs view adds meaningful detail. Check the actual desktop and narrow-screen routes, accessible text and links. Avoid forcing one diagram shape onto all 44 groups.
3. Record coverage by group, including exceptions. Reuse canonical guide data where practical. No new independent catalog requested.

[Source index](../README.md#docs) · [Runner specs and tickets](../README.md#runner) · [V1 guide sources](https://github.com/aiur-team/aiur/tree/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/guides)

At V1 c2f6c95 compare BO-01 #9061–#9064 and BO-20 #9134–#9136 with `01-13.json` and `14-26.json`. Review BO-56 #9272 for public data, #9273 for route continuity and #9275 for browser checks. These are related tickets. Their current scope does not establish a docs-wide rewrite. The researcher owns implementation choices.

## Connector quality across screen sizes

**Reviewer observation, desktop Runner.** The left and right arrows have a small clear gap at the Agent box. The Workspace and Your app connectors appear to run over its border. Use this as the first regression case. This is a user-reported observation, pending browser verification.

**Scope.** Preserve the compact homepage concept while correcting visual defects. Apply the same standard to every diagram on both surfaces. Include shared visual primitives (BO-47) and the BO-56 browser checks (#9275) in the review.

**Acceptance checks**

- Trace each path from source to target. Maintain consistent clearance at equivalent endpoints. No segment should ride along a box border, obscure a label, clip an arrowhead or create a false connection. Make intentional joins and crossings unambiguous.
- Check wide desktop, narrow mobile and intermediate container widths. Resize continuously through layout breakpoints. Recheck after fonts load, at increased zoom and with labels that wrap. Include the most crowded diagrams as well as Runner.
- For Runner, compare the four sides of Agent in the compact card. On the detailed view, also follow the retry path to the original attempt. Every arrow must still identify the intended target after reflow.
- Suggested verification for the researcher — combine geometry checks across the full set with visual inspection of crowded and changing layouts. Record the route, width and failing screenshot for regressions. No specific rendering library prescribed.

## Homepage stage labels

**Reviewer observation and request.** The homepage hides the stage names in the vertical navigation at some resolutions. Keep **Understand**, **Plan**, **Build**, **Review** and **Ship** visible as text at every resolution.

**Acceptance check.** On the homepage, including /#components, resize continuously through responsive breakpoints from desktop to the narrowest supported mobile width. Verify that each stage name is readable without hover, tap or expansion and stays associated with its section. Allow the layout to reflow while preserving the words. Check for clipping and overlap with the diagrams. Include this in public-site browser review alongside BO-56 #9275. Reported by the reviewer, pending live verification.

## Single-word component names

**Reviewer observation and direction.** The factory demo at the top of the homepage still shows two-word component names. Use the same single-word name for each component wherever it appears on the site. The reviewed main website/public/directory.json has single-word names for all 44 groups. The demo mismatch is user-reported.

**Acceptance check.** Step through the entire demo, including changing captions and accessible labels. Compare component names with the directory, navigation, cards, diagrams, search results and docs at desktop and mobile widths. For example, use Runner wherever the public component is named. Explain the individual tools underneath it in descriptive text. Preserve working links and technical identifiers. Review BO-56 #9272, #9273 and #9275 for shared catalog data, routes and browser coverage.
