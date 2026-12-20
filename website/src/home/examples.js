// Every step pairs an outline glyph with a visible label. Values are illustrative.
export const examples = {
  'cli': [
    'Run individual tools from a terminal or script.',
    ['command-line','List blockers'], ['share','Read build plan'], ['ticket','3 blocked tickets']
  ],
  'tui': [
    'Explore saved work with your terminal pager.',
    ['window','Open saved queue'], ['ticket','Find ticket'], ['link','See blocker']
  ],
  'dashboard': [
    'Bring your chosen tools together on one screen.',
    ['share','Build plan'], ['squares-plus','Add inbox'], ['rectangle-group','One dashboard']
  ],
  'aiur-sdk': [
    'Call individual Aiur tools directly from TypeScript.',
    ['code-bracket','TypeScript app'], ['wrench','Request fix'], ['ticket','Ticket updated']
  ],
  'mcp-server': [
    'Give agents direct access to a selected set of tools.',
    ['user-circle','Remote agent'], ['puzzle-piece','Read usage'], ['banknotes','Ticket cost']
  ],
  'web-api-host': [
    'Serve component data and live updates to web apps.',
    ['signal-pulse','Build finished'], ['globe-alt','Send update'], ['window','Page refreshes']
  ],
  'group-chat': [
    'Bring people and agents into the same conversation.',
    ['user-circle','You ask'], ['chat-bubble-left-right','Release chat'], ['user-group','Agents reply']
  ],
  'request': [
    'Answer an agent’s Request with a Command.',
    ['chat-bubble-bottom-center-text','Request'], ['user-circle','Command'], ['check-badge','Agent acts']
  ],
  'conversations': [
    'Find the exchange that explains an agent’s decision.',
    ['pause-circle','Paused build'], ['magnifying-glass','Search replies'], ['chat-bubble-oval-left-ellipsis','Reason found']
  ],
  'message-delivery': [
    'Choose when to interrupt an agent and confirm delivery.',
    ['paper-airplane','Direct mention'], ['bell-alert','Queue notice'], ['inbox-stack','Receipt pending']
  ],
  'attention-inbox': [
    'Collect questions and alerts that still need a response.',
    ['bell-alert','Two alerts'], ['link','Same failure'], ['inbox-stack','One inbox item']
  ],
  'notification-rules': [
    'Choose which alerts reach each device and when.',
    ['check-badge','Build passed'], ['moon','Quiet hours'], ['device-phone-mobile','Phone stays quiet']
  ],
  'group-build-order': [
    'Map dependencies and find work that can run in parallel.',
    ['clipboard-document-list','Release plan'], ['share','Map blockers'], ['squares-2x2','3 parallel tasks']
  ],
  'group-intake': [
    'Find related work before opening another ticket.',
    ['chat-bubble-bottom-center-text','Add autosave'], ['magnifying-glass','Find match'], ['ticket','Suggest extending #42']
  ],
  'group-queue': [
    'Set work priorities and share worker slots across projects.',
    ['queue-list','Fix in fifth'], ['arrow-up-tray','Move to front'], ['check','Priority saved']
  ],
  'group-tickets': [
    'Use recorded progress to resume a ticket safely.',
    ['pause-circle','Worker stopped'], ['document-magnifying-glass','Find existing PR'], ['user-circle','Request review']
  ],
  'work-claims': [
    'Give one worker exclusive ownership of a ticket.',
    ['user-group','Two workers'], ['lock-closed','Claim ticket 42'], ['play-circle','One starts']
  ],
  'group-runner': [
    'Delegate a task and reconnect to the same run.',
    ['chat-bubble-bottom-center-text','Prompt'], ['agent','Agent'], ['folder-open','Workspace'],
    ['window','Your app'], ['signal-pulse','Progress'],
    ['archive-box','Output'], ['document-text','Summary'], ['clipboard-document-list','Exit status']
  ],
  'agent-sandbox': [
    'Limit what a worker can access and consume.',
    ['cpu-chip','Large build'], ['shield-check','Memory cap'], ['check','Other jobs run']
  ],
  'workspace-manager': [
    'Give each worker a separate copy of the code.',
    ['code-bracket','Same commit'], ['folder-plus','Two workspaces'], ['square-2-stack','Separate edits']
  ],
  'workspace-prewarming': [
    'Prepare dependencies once so parallel workers start faster.',
    ['folder-open','Fresh checkout'], ['fire','Install once'], ['user-group','16 workers ready']
  ],
  'host-actions': [
    'Run a task on another machine and get the result.',
    ['computer-desktop','Choose gaming PC'], ['camera','Capture build 7'], ['window','Screenshot ready']
  ],
  'session-launcher': [
    'Open a project terminal and reconnect to it later.',
    ['command-line','Run tests'], ['pause','Step away'], ['window','Rejoin session']
  ],
  'group-providers': [
    'Pick a model and effort level using available quota.',
    ['chart-pie','Unused quota'], ['calendar-days','Reset tonight'], ['bolt','Raise effort']
  ],
  'capability-routing': [
    'Use native tools first and bridge missing capabilities.',
    ['user-group','Different models'], ['arrows-pointing-out','Route via Khala'], ['chat-bubble-left-right','Message received']
  ],
  'group-workflow': [
    'Connect reusable steps and resume where work paused.',
    ['swatch','Approved mock'], ['window','Try prototype'], ['code-bracket','Build screen']
  ],
  'group-scheduler': [
    'Match ready work to machines that can handle it.',
    ['camera','Render preview'], ['cpu-chip','Find free GPU'], ['play-circle','Render starts']
  ],
  'host-capacity': [
    'Check whether a machine can handle another worker.',
    ['folder-open','2 GB free'], ['server-stack','5 GB needed'], ['pause-circle','Build waits']
  ],
  'group-triggers': [
    'Start a task when an event or schedule matches.',
    ['calendar-days','Midnight'], ['signal','Start cleanup'], ['folder-open','Space reclaimed']
  ],
  'pr-evidence-check': [
    'Check that review evidence matches the latest code.',
    ['camera','Old screenshot'], ['code-bracket','Layout changed'], ['exclamation-triangle','New proof needed']
  ],
  'review-policy': [
    'Decide which changes need a person’s approval.',
    ['banknotes','Billing change'], ['scale','Check risk'], ['user-circle','Human review']
  ],
  'ci-diagnosis': [
    'Explain why a check failed and suggest the next step.',
    ['x-mark','Tests failed'], ['document-magnifying-glass','Runner offline'], ['arrow-path','Suggest retry']
  ],
  'merge-queue': [
    'Merge approved changes in order and confirm each landed.',
    ['check-badge','Approved fix'], ['merge-branches','Merge into main'], ['document-check','Commit verified']
  ],
  'main-branch-health': [
    'Show whether every required check passed on the latest commit.',
    ['check','Previous pass'], ['code-bracket','New commit'], ['pause-circle','Checks pending']
  ],
  'release-automation': [
    'Publish changed packages and skills on a schedule.',
    ['puzzle-piece','Tool changed'], ['calendar-days','Nightly build'], ['rocket-launch','New version']
  ],
  'release-manager': [
    'Deploy a release, check its health and recover from failures.',
    ['rocket-launch','Trial rollout'], ['heart','Check fails'], ['arrow-path','Restore version']
  ],
  'repository-mirror': [
    'Combine live repository events and later checks without duplicates.',
    ['chat-bubble-bottom-center-text','Review comment'], ['arrow-path','Seen again'], ['bell','One notification']
  ],
  'group-usage': [
    'Track token use and costs across runs and retries.',
    ['ticket','Ticket 42'], ['arrow-path','Three retries'], ['banknotes','Retry cost $4']
  ],
  'group-quota': [
    'See remaining usage limits and when they reset.',
    ['chart-pie','5% left'], ['calendar-days','Reset at noon'], ['play-circle','Review fits then']
  ],
  'spend-limits': [
    'Check the budget before starting more work.',
    ['wallet','$10 left'], ['banknotes','$15 forecast'], ['pause-circle','Analysis paused']
  ],
  'group-delivery': [
    'Find where work slows down and why.',
    ['ticket','Slow tickets'], ['chart-bar','Compare stages'], ['user-circle','Review took 80%']
  ],
  'group-experiments': [
    'Test whether a change improves delivery without increasing failures.',
    ['folder-open','Cold checkout'], ['fire','Try prewarming'], ['chart-bar','3 min saved']
  ],
  'experiment-statistics': [
    'Check how reliable an apparent improvement really is.',
    ['chart-bar','Faster builds'], ['magnifying-glass','Check outliers'], ['scale','Gain uncertain']
  ],
  'configuration-optimizer': [
    'Use past runs to suggest a settings change worth testing.',
    ['signal-pulse','Builds slowing'], ['cpu-chip','CPU saturated'], ['adjustments-horizontal','Try 4 workers']
  ],
  'fleet-view': [
    'See one project’s progress across multiple machines.',
    ['server-stack','Three machines'], ['signal','One offline'], ['computer-desktop','Two reporting']
  ],
  'event-journal': [
    'Send one event to multiple listeners and replay missed updates.',
    ['check-badge','Build passed'], ['book-open','Publish once'], ['rectangle-group','Two views update']
  ],
  'incident-alerts': [
    'Group repeated failures and tell you when service recovers.',
    ['exclamation-triangle','200 failures'], ['bell-alert','One incident'], ['heart','Service restored']
  ],
  'group-telemetry': [
    'Combine live and imported observations into one run history.',
    ['calendar-days','Open timeline'], ['merge-branches','Read merge event'], ['chart-bar','Merge recorded']
  ],
  'run-snapshots': [
    'Reconstruct a run’s current status from its event history.',
    ['pause-circle','Job paused'], ['signal','Phone reconnects'], ['device-phone-mobile','Shows paused']
  ],
  'group-gateway': [
    'Discover a machine’s capabilities and access its permitted controls.',
    ['server','Select machine'], ['folder-open','Choose project'], ['queue-list','View remote queue']
  ],
  'project-runtime': [
    'Run independent projects on one machine within shared limits.',
    ['server-stack','Two projects'], ['folder-plus','Reload one'], ['user-group','Other keeps running']
  ],
  'executor-fallback': [
    'Coordinate several agents through one optional command center.',
    ['user-circle','Release lead'], ['share','Delegate tasks'], ['inbox-stack','Collect decisions']
  ],
  'ui-kit': [
    'Reuse the same interface controls across differently styled apps.',
    ['window','Approval dialog'], ['swatch','Change theme'], ['check-badge','Same behavior']
  ],
  'build-activity-board': [
    'Explore the same work across timelines, boards and graphs.',
    ['calendar-days','Release timeline'], ['magnifying-glass','Filter stalled'], ['view-columns','Show on board']
  ],
  'conversation-widget': [
    'Add chat, voice and attachments to an existing app.',
    ['camera','Attach screenshot'], ['microphone','Dictate bug'], ['chat-bubble-bottom-center-text','Message ready']
  ],
  'ticket-details': [
    'Inspect a ticket’s owner, history and evidence in place.',
    ['ticket','Blocked ticket'], ['document-text','Open history'], ['chat-bubble-left-right','Read objection']
  ],
  'voice-conversation': [
    'Talk to an agent and interrupt its spoken replies.',
    ['speaker-wave','Daily update'], ['microphone','What’s blocked?'], ['ticket','Hear ticket 42']
  ],
  'speech-transcription': [
    'Turn speech into editable text as you talk.',
    ['microphone','Voice note'], ['language','Live captions'], ['document-text','Ticket draft']
  ],
  'speech-synthesis': [
    'Read text aloud in a voice you choose.',
    ['document-text','Daily digest'], ['sound-wave','Pick voice'], ['speaker-wave','Play summary']
  ],
  'elevenlabs-adapter': [
    'Check which speech tasks a provider supports before sending audio.',
    ['document-text','Dictation or live chat'], ['sound-wave','Check the provider'], ['chart-pie','Report usage']
  ],
  'stream-deck': [
    'Put project controls and status on physical keys.',
    ['squares-deck','Press pause'], ['queue-list','New jobs wait'], ['check','Active jobs finish']
  ],
  'phone-app': [
    'Check project progress and answer requests from your phone.',
    ['device-phone-mobile','Review alert'], ['camera','Compare previews'], ['paper-airplane','Request edits']
  ],
  'watch-app': [
    'Glance at an alert and continue on your phone.',
    ['check-badge','Milestone met'], ['watch-face','Wrist alert'], ['device-phone-mobile','Open on phone']
  ],
  'push-relay': [
    'Deliver encrypted alerts to the devices you’ve registered.',
    ['bell','Private alert'], ['lock-closed','Encrypted relay'], ['device-phone-mobile','Read on phone']
  ],
  'device-pairing': [
    'Connect a device to a machine and choose a project.',
    ['qr-code','Scan code'], ['server','Pair machine'], ['folder-open','Choose project']
  ],
  'group-discovery': [
    'Find a useful tool by describing your task.',
    ['chat-bubble-bottom-center-text','Slow setup'], ['magnifying-glass','Find tools'], ['fire','Try prewarming']
  ],
  'group-skills': [
    'Install and update skills with their scripts and guides.',
    ['book-open','Pick skill'], ['archive-box','Include guides'], ['check-badge','Ready offline']
  ],
  'research-spike': [
    'Turn an open question into a recommendation backed by sources.',
    ['question-mark-circle','Build or reuse?'], ['document-magnifying-glass','Check sources'], ['puzzle-piece','Reuse module']
  ],
  'mcp-builder': [
    'Turn an existing function into a tool agents can call.',
    ['code-bracket','List scenes'], ['wrench','Create MCP tool'], ['check-badge','Results match']
  ],
  'documentation-site': [
    'Keep component guides and examples aligned with published versions.',
    ['rocket-launch','Version 2'], ['book-open','Refresh guide'], ['command-line','Test example']
  ],
  'artifact-bridge': [
    'Retrieve an approved artifact through an authorized agent.',
    ['window','Request mock'], ['link','Ask owner'], ['document-check','Version confirmed']
  ],
  'configuration': [
    'Combine settings and explain which value takes effect.',
    ['cog-6-tooth','Default 4'], ['folder-open','Project sets 8'], ['adjustments-horizontal','8 workers']
  ],
  'project-setup': [
    'Prepare a repository with just the tools you choose.',
    ['folder-plus','New project'], ['fire','Add prewarming'], ['document-check','Setup ready']
  ],
  'group-tracker': [
    'Read and update tickets across different issue trackers.',
    ['ticket','Pick ticket'], ['arrows-right-left','Switch tracker'], ['clipboard-document-list','See same fields']
  ],
  'github-access': [
    'Share cached GitHub reads and protect the API budget.',
    ['user-group','20 readers'], ['github-mark','One lookup'], ['document-text','20 answers']
  ],
  'shared-contracts': [
    'Define a common format for tools and their callers.',
    ['code-bracket','Rust function'], ['document-check','Shared format'], ['puzzle-piece','TypeScript client']
  ],
  'group-testing': [
    'Test components independently and compare results across versions.',
    ['cube','Clean install'], ['play','Replay example'], ['scale','Compare versions']
  ],
  'group-code-health': [
    'Catch duplicate logic and unwanted dependencies in proposed changes.',
    ['document-duplicate','Duplicate code'], ['link','Find original'], ['code-bracket-square','Reuse function']
  ]
};
