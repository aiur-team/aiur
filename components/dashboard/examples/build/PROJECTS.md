# Choose a project

An optional host for viewers with more than one project. It names the active project, offers the others and gives each choice its own Build mount. A page with one project can keep calling `mountBuild` directly.

## Use it

Load `@aiur/dashboard/build-projects.css` with the [Build styles](README.md#bind-the-host).

```ts
import { mountBuildProjects } from '@aiur/dashboard/build-projects'

const projects = mountBuildProjects(root, {
  viewer: { actor, account },
  signal: session.signal,
  now: Date.now,
  list: () => heldProjects,
  open: (choice, signal) => bindBuild(choice, signal),
})
```

- `list()` returns `{ actor, account, expiresAtMs, projects }` from a read this viewer already has. Each project has its `project`, `repository`, optional `instance`, `grant`, `grantRevision` and an approved display `name`. Return `null` without access.
- `label` is always shown after the name. Projects with the same name each need one. If two still look the same, neither can be opened. The page never shows an identity in place of a name.
- `open(choice, signal)` checks access again and returns a [Build host](README.md#bind-the-host) with that `signal`, the same viewer, project and grant, and a new `epoch`. Return `null` if the project cannot open. Stop pending work when the signal aborts.
- `requested` opens one project chosen elsewhere. It needs exactly one match.
- Call `refresh()` when the list, a grant or a Build reading changes. Abort `signal` when the session ends. Nothing polls.

## What the viewer sees

A sole project opens by itself unless `requested` names another. With several, the viewer picks. An unknown, removed or ambiguous request shows the list. No other project opens in its place, even if one remains. The list is read again just before an automatic opening. If a second match is there, the viewer picks.

The old view ends before the next project is asked for. Each choice starts in the normal view without the last filters or ticket. Only the light or dark choice carries over. A late answer is ignored.

Lost access clears the name and board. A changed grant opens the same project again under a new mount. If one project fails to open, the others stay available. If the list expires or cannot be read, all names go away.

The host keeps project identities, grants and tickets out of storage, the address and browser history. Leave `history` out of the Build host. A shared address could otherwise lead back to another project's view.

This host has no Runtime controls. It never reads `newStarts`, so Settings has no switch for new work here. A page that calls `mountBuild` directly can still [add it](README.md#pause-new-starts).

## Replies belong to the contribution

The chooser is read only and grants nothing. The Build host that `open` returns can still bring a [Ticket](TICKET.md) or Executor contribution, and that part can send. Its owner grants each conversation and checks access again on every call. For a read-only page, supply read-only contributions, such as `ticketPanel` without `chat`.

- Bind each conversation to its project, repository, grant and ticket opening. Two projects can use the same ticket number.
- Keep the draft owner for the session and the grant, not for one opening. The viewer then finds unsent words after a switch. Opening a ticket again sends nothing.
- End that owner when the grant or the session ends, before you call `refresh()`. A new grant starts without the old words. A new name is not a new grant.
- After a wait in `open`, check the signal and the grant again before you create an owner.
- After a switch during a send, the draft stays [pending](CHAT.md#recover-a-pending-reply). **Check & retry** asks for the original key first.

## Check it

Use the [consumer and tools](README.md#offline-browser-check) from the Build example. Both commands run offline.

```bash
node components/dashboard/examples/build/verify-projects.mjs "$consumer" "$tools"
node components/dashboard/examples/build/projects.mts "$consumer" "$tools" "$output"
```

The first exercises the installed packages at 320, 390 and 1440 px in both themes. The second writes a page to try yourself. Two projects share the name Radar and the same ticket numbers.

```bash
node components/dashboard/examples/build/verify-project-chat.mjs "$consumer" "$tools"
```

[This check](verify-project-chat.mjs) also needs `@aiur/conversation-widget` and `@aiur/request-widget` in the consumer. It switches projects while a ticket loads, before a reply is published and after its receipt is lost. It also ends or changes a grant, renames a project, ends the session and answers an opening too late. Both projects have ticket 5 with the same attempt. A person closes the ticket and then switches. A second run changes the project by script while the ticket is still open, because the open dialog blocks the switch button. The [page](project-chat.ts) uses the [operator example](operator-ticket.ts) as the only owner of drafts and publication, one per project and grant. A simulated wire delays the calls and counts them without names, words or draft keys. As a control, a host that finds conversations by ticket number alone must fail.

The project list, Build, Ticket Details and the planning projection are the installed packages. The [example host](project-host.ts) simulates grants, delays and lost access. It does not reach a tracker or a running Aiur.

## V0 provenance

The rules follow `project_scope.ex` and `projects_home_live.ex` at `be8676b3be01919d599e82492bc8e64ec71921fc`: a sole project opens, several need a choice and an unknown one returns to the list. V0 kept the choice in the address and session, and fell back to the sole project when a remembered one was gone. This host does neither.
