# @aiur/build-activity

Mount Aiur's List, Kanban, cross-ticket Timeline and Build Order in a host that already knows which game or project its viewer may access. The package includes the dashboard's List, Kanban, card, timeline and dependency geometry modules and the published Build Order renderer.

```js
import { buildActivityHttp, mountBuildActivity } from '@aiur/build-activity';
import '@aiur/build-activity/style.css';

const activity = mountBuildActivity(document.querySelector('#activity'), {
  source: buildActivityHttp({ baseUrl: location.origin, token: grant, project: 'owner/repository' }),
  view: 'list',
  onActivate({ identity, member, origin }) {
    openTicket({ identity, member, origin });
  },
});

activity.setFilters({ lane: ['design'] });
activity.setView('kanban');
```

`onActivate` and the bubbling `aiur-build-activity:activate` event carry the repository, member ID and kind as `identity`. Keep all three when keying host state. Send a tracked member to `@aiur/ticket-detail` using a grant for that ticket and repository. An authorized planning member can use the dialog's read-only `planning` option with its authorized planning document or title. The trigger in `origin` can be an HTML row/card or an SVG Build Order node.

`setView`, `setFilters`, `setBuildOrderRoot` and `update` let the host own navigation, selection, filter controls and initial data. `setSource` clears the previous grant's data and cancels reads. `dispose` removes the mount and aborts polling, graph and history requests. A mount polls its source every 30 seconds by default. Set `pollMs: null` to drive updates explicitly. Polling retains loaded history while the snapshot version is stable and starts from the newest page when it changes.

Use the light DOM stylesheet in a light DOM host. A shadow host can load the same stylesheet into its shadow root. The visual adapter exposes `--aiur-activity-text`, `--aiur-activity-surface`, `--aiur-activity-line`, `--aiur-activity-accent` and `--aiur-activity-viewport-height`. Hosts provide surrounding tabs, filters and selection workflows.

## Release artifacts

Check out the reviewed Aiur commit and run `npm pack` in this directory using the repository's pinned Node version. Keep the commit SHA and SHA-256 of the tarball with the host pin. `prepack` builds from the dashboard assets in that checkout. The packed runtime supports Node 20+ and evergreen browsers. The repository's Chromium fixture builds and unpacks both packages before testing the host integration.

Use `npm run types:check` to compare the published declarations with the source, and `npm run types:generate` when changing the public types. These commands use the repository's locked component compiler installed from the repo root with `npm ci --prefix scripts/components --ignore-scripts`.
