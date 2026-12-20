# When V1 becomes useful

[Build order](README.md#build-order) · [Research first](studies/README.md) · [Trial design](FACTORIES.md)

**Historical rollout options.** Use the [current pilot](implementation/launch/PILOT.md) for priority and staffing. Work on one component at a time. The parallel examples below identify independent tests only.

Six milestones answer when a user could first benefit. Seven waves describe the longest dependency chain across all 78 proposals. The first pilot needs only a supervised runner. The ordering allows one team to use a verified piece while another investigates later interfaces. No worker, quota reservation or migration is scheduled.

## 1. First handoff

Recover one delegated run without chasing it in chat.

**Pilot**  [BO-01](area-04.md#bo-01)

Run one supervised V1 task in a clean workspace. Close the initiating session and recover the same result. Require independent recovery and separate authorization before using it for another task.

**Focus**  Keep the direct comparison within Runner. Then take Request and Message Delivery in turn. Check ownership before every change. Validate the existing Khala packages before considering a rewrite.

**Proof**  [BO-03](area-03.md#bo-03), [BO-50](area-02.md#bo-50)

Drop the reply after acceptance, switch login, mute the channel and reconnect. Require one owner, one launch and one recorded result. A chat receipt alone cannot pass.

**Fallback**  Keep the direct launcher. Reconcile a missing result by run ID before allowing another attempt.

**Priority order in this milestone**  [BO-01](area-04.md#bo-01), [BO-03](area-03.md#bo-03), [BO-04](area-14.md#bo-04), [BO-20](area-04.md#bo-20), [BO-49](area-02.md#bo-49), [BO-50](area-02.md#bo-50), [BO-12](area-14.md#bo-12), [BO-05](area-08.md#bo-05)

## 2. One coordinator

Give one agent a goal and let it recover the work.

**Pilot**  [BO-08](area-03.md#bo-08), [BO-09](area-03.md#bo-09), [BO-19](area-05.md#bo-19)

Drive a V1 change from intake through a reviewed PR. Run its checks in parallel. Use the current approved merge path and close only after observing the merge. Keep OGM on its own workflow.

**Parallel work**  Prototype the transition rules from fixtures while the tracker, workflow and decision operations take shape. Start with a coordinating skill in a normal session. Add durable listeners after manual replay works.

**Proof**  [BO-78](area-09.md#bo-78), [BO-17](area-06.md#bo-17), [BO-18](area-05.md#bo-18)

Replay the same comment and delayed CI result, then kill the coordinator. Recover the existing PR, open a Request for the current revision, receive one Command and continue unrelated work. Finish with and without a coordinator.

**Fallback**  Disable new wakes and let the assigned worker finish. A human or a new session can request the same next action.

**Priority order in this milestone**  [BO-02](area-13.md#bo-02), [BO-07](area-13.md#bo-07), [BO-08](area-03.md#bo-08), [BO-09](area-03.md#bo-09), [BO-19](area-05.md#bo-19), [BO-15](area-02.md#bo-15), [BO-78](area-09.md#bo-78), [BO-16](area-09.md#bo-16), [BO-17](area-06.md#bo-17), [BO-18](area-05.md#bo-18)

## 3. Resource split

Reserve weekly allowance separately from machine time.

**Pilot**  [BO-29](area-03.md#bo-29), [BO-23](area-07.md#bo-23), [BO-28](area-05.md#bo-28)

Replay an OGM and V1 backlog against the same two accounts on two machines. Show the next eligible job, its limiting resource and when it can run. Preview changes before enforcement.

**Parallel work**  Build account readings and local capacity probes independently. Replay OGM usage fixtures now. Compare the proposed placement with actual direct assignments while keeping the existing launchers.

**Proof**  [BO-24](area-07.md#bo-24), [BO-30](area-05.md#bo-30), [BO-21](area-13.md#bo-21)

Race both hosts for the last allowance, lower a share midweek and cross a reset. Count commitments once. Idle CPU can be lent without moving a single unit of protected provider quota.

**Fallback**  Return to explicit assignments within the last verified limits. Hold disputed or unmeasurable automatic spend. Keep local reporting available.

**Priority order in this milestone**  [BO-28](area-05.md#bo-28), [BO-23](area-07.md#bo-23), [BO-22](area-07.md#bo-22), [BO-29](area-03.md#bo-29), [BO-25](area-07.md#bo-25), [BO-30](area-05.md#bo-30), [BO-24](area-07.md#bo-24), [BO-21](area-13.md#bo-21)

## 4. Two machines

Keep the PC and NUC busy from one conversation.

**Pilot**  [BO-37](area-09.md#bo-37), [BO-38](area-09.md#bo-38)

First run two isolated projects on one host. Then prove the same claim and limits from both hosts. Add each cloud route independently after it passes a real acceptance and result check.

**Parallel work**  Begin workspace and sandbox tests in the first batch. In parallel, record host capacity, test a provider without a local CLI and prepare the gateway outage fixtures. Prewarm only where cold starts cost time.

**Proof**  [BO-39](area-09.md#bo-39), [BO-30](area-05.md#bo-30), [BO-50](area-02.md#bo-50), [BO-78](area-09.md#bo-78), [BO-24](area-07.md#bo-24)

Run a 30-minute contention test. Disconnect each host, pause one project and remove the coordinator. Require zero duplicate starts, stale publications and cap violations. The healthy project must continue.

**Fallback**  Pause new remote starts, drain or reconcile in-flight claims and continue eligible work on one machine. A disconnected peer has unknown capacity.

**Priority order in this milestone**  [BO-13](area-04.md#bo-13), [BO-26](area-04.md#bo-26), [BO-37](area-09.md#bo-37), [BO-38](area-09.md#bo-38), [BO-31](area-09.md#bo-31), [BO-32](area-09.md#bo-32), [BO-39](area-09.md#bo-39), [BO-27](area-04.md#bo-27), [BO-40](area-03.md#bo-40), [BO-53](area-01.md#bo-53)

## 5. OGM migration

Move one OGM operation at a time and measure the difference.

**Pilot**  [BO-22](area-07.md#bo-22)

Start read-only usage comparisons as soon as the ledger works. After the Aiur pilot passes, opt one OGM job into V1 launch. Move ticket handling, placement, reviews and merge authority in separate steps.

**Parallel work**  Keep OGM product decisions flowing through its existing review channel. Prepare the consumer import map, direct control samples, rollback switch and visual comparisons while V1 is being built.

**Proof**  [BO-05](area-08.md#bo-05), [BO-33](area-08.md#bo-33), [BO-61](area-08.md#bo-61), [BO-11](area-06.md#bo-11), [BO-48](area-01.md#bo-48)

Compare matched tasks through verified merge. Require no added duplicate work or missed reviews, no slower median or tail, and fewer manual rescues. Prove a clean OGM install without legacy Aiur before retiring the final dependency.

**Fallback**  Stop intake for the affected operation. Reconcile accepted work before switching its single writer back to the direct OGM path. Keep other successful integrations.

**Priority order in this milestone**  [BO-33](area-08.md#bo-33), [BO-61](area-08.md#bo-61), [BO-14](area-06.md#bo-14), [BO-06](area-06.md#bo-06), [BO-10](area-06.md#bo-10), [BO-11](area-06.md#bo-11), [BO-34](area-06.md#bo-34), [BO-35](area-09.md#bo-35), [BO-36](area-02.md#bo-36), [BO-44](area-01.md#bo-44), [BO-43](area-06.md#bo-43), [BO-45](area-01.md#bo-45), [BO-47](area-10.md#bo-47), [BO-48](area-01.md#bo-48)

## 6. Wider library

Expand only where a component beats the direct workflow.

**Pilot**  [BO-41](area-12.md#bo-41), [BO-42](area-12.md#bo-42)

Package proven operations for other projects. Move an interface up when a real consumer needs it. The library-wide test verdict comes last.

**Parallel work**  Work on independent host bindings and release paths against pinned fixtures. Keep tests in every component from its first change.

**Proof**  [BO-77](area-14.md#bo-77)

Demonstrate a standalone install, a composed factory and a themed OGM consumer. Exercise the same operation through multiple clients. Retire redundant implementation when native support catches up.

**Fallback**  Revert the affected package alone. Unavailable optional clients must leave direct operations usable.

**Priority order in this milestone**  [BO-41](area-12.md#bo-41), [BO-42](area-12.md#bo-42), [BO-46](area-01.md#bo-46), [BO-52](area-01.md#bo-52), [BO-58](area-10.md#bo-58), [BO-59](area-10.md#bo-59), [BO-60](area-10.md#bo-60), [BO-54](area-13.md#bo-54), [BO-56](area-12.md#bo-56), [BO-57](area-06.md#bo-57), [BO-51](area-02.md#bo-51), [BO-55](area-12.md#bo-55), [BO-62](area-08.md#bo-62), [BO-63](area-12.md#bo-63), [BO-64](area-04.md#bo-64), [BO-65](area-04.md#bo-65), [BO-66](area-02.md#bo-66), [BO-67](area-12.md#bo-67), [BO-68](area-11.md#bo-68), [BO-69](area-11.md#bo-69), [BO-70](area-11.md#bo-70), [BO-71](area-11.md#bo-71), [BO-72](area-11.md#bo-72), [BO-73](area-11.md#bo-73), [BO-74](area-11.md#bo-74), [BO-75](area-11.md#bo-75), [BO-76](area-11.md#bo-76), [BO-77](area-14.md#bo-77)

## How to coordinate

### Scope and dispatch

Review component notes, freeze the approved revision, then resolve overlapping writers and interfaces. Each handoff needs its ticket ID, pinned contract, allowed files, fixtures, acceptance command, direct baseline, stop conditions and rollback. Choose [Bash, Rust or TypeScript](studies/shell/selection.md) per operation. No V0 compatibility layer.

### First assignment

Only Agent Runner #9061 is first in the [proposed order](../../../V1.md). Leave the other components parked. Preserve separate ownership of shared schemas and lockfiles. A passing input establishes eligibility for review only.

### One agent, optional

Use a normal agent session as the command center. Prefer a working native delegation route, then an authorized cross-account bridge. A messaging bridge cannot make a non-launchable worker available. Probe launch, result retrieval, wake and cancellation independently for every host, account and current session.

### Lost messages

Record the dispatch key before sending. Track accepted, running and terminal receipts separately from chat. On silence, query the run owner. Respect mute, verify the new login and channel grant, reload unread IDs and reconcile before retry. Active polling is eligible only while the client can actually poll.

### Adjustable transitions

Ticket Handling derives one next action from GitHub facts and the current claim. A versioned project workflow selects optional steps, dependencies, review thresholds and waits. Dry-run a revision over saved events. Pin in-flight attempts until an explicit migration. Only evidence for the current revision can release a gate.

### When to interrupt

Batch routine Aiur findings into a checkpoint. Send one Request card for a material design conflict, a spending increase, an irreversible change or a failed safety check. Show alternatives, a recommendation and the affected revision. Prioritize OGM product reviews. Only affected work waits.

### What counts as faster

Before adoption, record comparable direct tasks by repo, size, task type, effort floor and available resources. Compare verified merges per operator hour, request-to-merge p50 and p90, ready-but-idle minutes, interventions, review latency, retries and provider usage per verified outcome. Include unfinished runs and separate waiting on the reviewer. Show sample sizes and uncertainty. Hold expansion on insufficient evidence.

## Follow a tracked change

These checkpoints describe a scenario. A state machine still needs evidence for each writer, retry, revision check and recovery path.

| Step | Expected behavior | Responsible component |
| --- | --- | --- |
| Request | Search open and merged work, active scopes and prior answers. Extend a match once. | Intake |
| Ready | Check the current revision, dependency proof and budget. Acquire one claim before launching. | Work Claims |
| Running | Persist one attempt and terminal result. On reconnect, inspect it before any retry. | Agent Runner |
| Review | CI and review events refer to the same head. Changes resume the existing PR. A human decision pauses its step only. | Ticket Handling |
| Merged | Verify the target revision on GitHub, close the work once and release reservations. A successful process exit is insufficient. | Issue Tracker |
