// Fictional website projects in the same order as the four products in projects.js.
const step = (station, component, title, detail, extras = {}) => ({ station, component, title, detail, ...extras });
const message = (from, to, text) => ({ from, to, text });

export const middle = [
  {
    title: 'Wind Island launch page',
    short: 'Avoid duplicate work',
    ask: 'I want landowners to request a call about hosting a turbine from our new wind power site.',
    steps: [
      step(0, 'group-intake', 'Start with the visitor', 'A farmer reading about turbine leases needs a way to talk to the Wind Island team.'),
      step(0, 'group-intake', 'Search the launch backlog', 'An open ticket called Landowner leads mentions a phone number and a preferred call time.'),
      step(1, 'ticket-details', 'Compare the two briefs', 'Marketing wants a callback form. Sales wants the same fields sent to its leasing inbox.'),
      step(1, 'group-tracker', 'Inspect the open branch', 'A developer has already built the form below the wind farm photo on the launch page.'),
      step(1, 'group-chat', 'Ask about the handoff', 'The planner checks whether the open change covers the whole trip from browser to inbox.', {
        message: message('Planner', 'Developer', 'Does your form send the preferred time to the leasing team?')
      }),
      step(2, 'message-delivery', 'Confirm the overlap', 'The developer replies from the active session with a link to the delivery test.', {
        message: message('Developer', 'Planner', 'Yes. I’m testing the leasing inbox with a sample callback.')
      }),
      step(2, 'group-intake', 'Keep one ticket', 'The planner links the new brief to Landowner leads and keeps the existing owner.'),
      step(3, 'group-build-order', 'Trace the path to sales', 'The page can launch once a test visitor can send a callback and see confirmation.'),
      step(3, 'group-workflow', 'Prepare a test inbox', 'A tester sets up a private mailbox while the developer finishes the form.'),
      step(4, 'work-claims', 'Protect the active change', 'A second machine sees the existing claim and skips starting another form builder.'),
      step(4, 'workspace-manager', 'Isolate the delivery test', 'The tester gets a clean copy of the site and leaves the developer’s branch intact.'),
      step(5, 'group-runner', 'Invite a call', 'The developer adds a “Call me” button below the introduction to turbine leases.'),
      step(5, 'group-runner', 'Let visitors pick a time', 'The form offers morning or afternoon and shows which time zone the team uses.'),
      step(5, 'group-runner', 'Send the contact details', 'The site routes the phone number and time to the leasing inbox after the visitor submits.'),
      step(5, 'group-chat', 'Hand over the preview', 'The developer shares the preview link and asks the tester to follow the visitor’s path.', {
        message: message('Developer', 'Tester', 'Try the afternoon option and check what arrives in the inbox.')
      }),
      step(6, 'group-testing', 'Try a missing number', 'The form points to the empty phone field and remembers the afternoon choice.'),
      step(6, 'group-testing', 'Send a sample callback', 'The tester enters a sample number. One message arrives with the correct time of day.'),
      step(6, 'host-actions', 'Capture the confirmation', 'A phone preview shows the visitor when to expect a call after the team receives the form.'),
      step(7, 'pr-evidence-check', 'Follow the sample submission', 'The reviewer matches the phone preview and mailbox test to the current website build.'),
      step(7, 'review-policy', 'Try a quick double tap', 'A second tap before confirmation sends two copies of the same callback to sales.', {
        rework: true, message: message('Reviewer', 'Developer', 'Please make a repeated tap count as one callback.')
      }),
      step(5, 'group-runner', 'Give each callback a number', 'The server recognizes a repeat submission and returns the first confirmation.', { rework: true }),
      step(6, 'group-testing', 'Repeat the double tap', 'The tester taps twice over a slow connection. Only one message reaches the mailbox.', { rework: true }),
      step(7, 'pr-evidence-check', 'Inspect the new test', 'The reviewer checks the double-tap result and the original afternoon test on the fix.', { rework: true }),
      step(7, 'review-policy', 'Approve the launch page', 'The reviewer approves the current change against both the marketing and sales briefs.'),
      step(8, 'merge-queue', 'Land one form', 'One reviewed branch reaches the website. Both briefs point to the same finished ticket.'),
      step(9, 'release-manager', 'Check the published page', 'A browser opens the new site and finds the callback form beneath the wind farm photo.'),
      step(9, 'dashboard', 'Show both teams the result', 'Landowners can choose a call time. Sales and marketing share one form and one delivery test.')
    ]
  },
  {
    title: 'Rover solar kit configurator',
    short: 'Keep work moving',
    ask: 'I want shoppers to add a solar panel to their Rover kit and see the total on a phone.',
    steps: [
      step(0, 'group-intake', 'Follow a shopper', 'The store sells an $80 robot kit. Shoppers have to visit another page to find its solar panel.'),
      step(0, 'ticket-details', 'Read the product brief', 'The panel costs $20. The store owner wants a choice on the kit page before checkout.'),
      step(1, 'research-spike', 'Try the narrowest phone', 'On a small screen, the product photo pushes the current price below the fold.'),
      step(1, 'group-intake', 'Separate price from placement', 'The team knows how to price the panel. The owner still needs to choose where the total goes.'),
      step(2, 'group-tracker', 'Give pricing its own ticket', 'The first ticket covers adding and removing one panel from the cart.'),
      step(2, 'group-tracker', 'Describe the mobile choice', 'The second ticket covers the product preview, the panel selector and the visible total.'),
      step(3, 'group-build-order', 'Draw two paths to checkout', 'The pricing test can start now. Only the display work needs a design decision.'),
      step(3, 'group-workflow', 'Plan a shared cart test', 'Both paths meet when a shopper adds a configured Rover and checks the checkout total.'),
      step(4, 'group-scheduler', 'Start both jobs', 'A designer prepares phone layouts while a developer works on the cart calculation.'),
      step(4, 'work-claims', 'Give each job one owner', 'The designer owns the preview ticket. The developer owns the cart rules.'),
      step(5, 'ui-kit', 'Compare two phone layouts', 'One mock shows the total beside the panel switch. The other pins it above Add to cart.'),
      step(5, 'request', 'Open a design Request', 'The designer opens a Request with both layouts and asks the store owner to choose.', {
        message: message('Designer', 'Store owner', 'Should the price stay by the switch or above Add to cart?')
      }),
      step(5, 'group-runner', 'Price the solar panel', 'While the Request is open, the developer adds $20 once and checks that removing it restores $80.'),
      step(5, 'request', 'Choose the pinned total', 'The store owner answers with a Command approving the pinned layout in this preview.', {
        message: message('Store owner', 'Designer', 'Keep the total above Add to cart so I can see both as I scroll.')
      }),
      step(5, 'group-workflow', 'Resume the display work', 'The designer pins the total above Add to cart. The earlier pricing checks still apply.'),
      step(6, 'group-testing', 'Build a $100 Rover', 'On a phone the tester selects the panel and sees the price change from $80 to $100.'),
      step(6, 'group-testing', 'Check the cart', 'One Rover and one panel reach checkout. Removing the panel brings the total back to $80.'),
      step(6, 'host-actions', 'Save the mobile preview', 'The tester captures the pinned total with the panel selected and again with it removed.'),
      step(7, 'pr-evidence-check', 'Compare the approved layout', 'The reviewer checks the phone images against the exact design the store owner chose.'),
      step(7, 'review-policy', 'Enlarge the text', 'At double text size, the pinned bar hides the last line of the solar panel description.', {
        rework: true, message: message('Reviewer', 'Designer', 'Can you leave room to read the whole description at 200%?')
      }),
      step(5, 'group-runner', 'Make room below the text', 'The designer lets the bottom spacing grow with the bar while keeping its approved placement.', { rework: true }),
      step(6, 'group-testing', 'Read to the last line', 'At double text size the full description scrolls into view and the $100 total stays visible.', { rework: true }),
      step(7, 'pr-evidence-check', 'Compare both text sizes', 'New phone previews show the same approved price placement at both text sizes.', { rework: true }),
      step(7, 'review-policy', 'Approve the shopping flow', 'The reviewer clears both changes after matching the displayed price to checkout.'),
      step(8, 'merge-queue', 'Bring the two changes together', 'The cart calculation lands first. The product page passes its checks against that change.'),
      step(8, 'merge-queue', 'Land the configurator', 'The reviewed product page reaches the store branch with the matching cart rules.'),
      step(9, 'release-manager', 'Try the published store', 'A shopper can add solar power, see $100 while scrolling and carry that total into checkout.')
    ]
  },
  {
    title: 'Lunar observation planner',
    short: 'Catch stale reviews',
    ask: 'I want to export a night of telescope observations from my browser, even when it spans midnight.',
    steps: [
      step(0, 'conversation-widget', 'Open the night log', 'An astronomer shares a planner screenshot with two observations on either side of midnight.'),
      step(0, 'group-intake', 'Compare the download', 'Both observations appear in the browser. The downloaded spreadsheet contains just the first.'),
      step(1, 'research-spike', 'Trace the missing observation', 'The export uses a calendar date. The planner groups observations by the selected night.'),
      step(1, 'research-spike', 'Pick a night to replay', 'The tester saves two sample readings at 23:55 and 00:10 UTC, fifteen minutes apart.'),
      step(2, 'group-tracker', 'Define a complete export', 'The ticket calls for one CSV file with both readings in order and a full date on each row.'),
      step(2, 'ticket-details', 'Keep the original example', 'The astronomer’s screen and the incomplete file give the team a repeatable comparison.'),
      step(3, 'group-build-order', 'Reuse the planner’s selection', 'The export can read the same observation IDs as the browser. No database change is needed.'),
      step(3, 'group-workflow', 'Plan an independent check', 'A reviewer will compare the exported times with the two original telescope readings.'),
      step(4, 'work-claims', 'Reserve the export change', 'One developer takes the download code while a tester prepares a fresh browser profile.'),
      step(4, 'workspace-manager', 'Pin the sample data', 'The tester loads the same night into a clean copy of the planner for each revision.'),
      step(5, 'group-runner', 'Use the selected night', 'The developer replaces the date filter with the planner’s list of observation IDs.'),
      step(5, 'group-runner', 'Preserve both dates', 'The exporter sorts readings by their full timestamps and writes the date and time on each row.'),
      step(5, 'group-chat', 'Share the first build', 'The developer hands revision A to the tester with a link to the saved night.', {
        message: message('Developer', 'Tester', 'Could you check the two readings across midnight in build A?')
      }),
      step(6, 'group-testing', 'Download the CSV', 'The tester opens the file from revision A. The second observation falls on the next date.'),
      step(6, 'pr-evidence-check', 'Attach the actual file', 'The pull request links the two-row CSV and the passing browser test to revision A.'),
      step(7, 'review-policy', 'Review the first export', 'An independent reviewer checks the order and approves revision A for the next release.'),
      step(7, 'repository-mirror', 'Catch a late edit', 'Before merge, the developer pushes revision B to label the time column explicitly as UTC.'),
      step(7, 'review-policy', 'Set aside the old approval', 'The review covers A. Revision B stays out of the merge queue until its own checks and review pass.', {
        message: message('Reviewer', 'Developer', 'Send me the CSV from B so I can verify the time column.')
      }),
      step(7, 'pr-evidence-check', 'Open the current file', 'A fresh browser test produces a CSV from B. The reviewer checks its UTC heading and dates.'),
      step(7, 'message-delivery', 'Try another time zone', 'In a browser set to Tokyo, the file labels local times as UTC. Both dates now look the same.', {
        rework: true, message: message('Reviewer', 'Developer', 'The Tokyo download starts at 08:55. It should say 23:55 UTC.')
      }),
      step(5, 'group-runner', 'Write times in UTC', 'The developer formats each timestamp in UTC before writing it to the file.', { rework: true }),
      step(6, 'group-testing', 'Compare two downloads', 'Browsers in London and Tokyo now export identical dates and times for the saved night.', { rework: true }),
      step(7, 'pr-evidence-check', 'Read the corrected files', 'The reviewer matches both downloads to the latest commit and verifies the fifteen-minute gap.', { rework: true }),
      step(7, 'review-policy', 'Approve the exact revision', 'The reviewer signs off on the current file with both readings and the UTC heading.'),
      step(8, 'merge-queue', 'Match the final commit', 'The queue lands the revision covered by both the browser test and the latest approval.'),
      step(9, 'release-manager', 'Reopen the saved night', 'The tester loads the updated planner in a new browser and downloads the same night again.'),
      step(9, 'group-testing', 'Take both readings home', 'The CSV shows 23:55 and 00:10 UTC on consecutive dates, exactly as the telescope recorded them.')
    ]
  },
  {
    title: 'Submarine reef bookings',
    short: 'Ship in stages',
    ask: 'I want families to see how many seats are left on each reef dive before they book.',
    steps: [
      step(0, 'group-intake', 'Plan a family dive', 'A family of four wants the morning submarine trip. The travel site only says Available.'),
      step(0, 'group-tracker', 'Find the two projects', 'The booking API owns seat inventory. A separate website lists the day’s reef departures.'),
      step(1, 'research-spike', 'Try the current response', 'The morning trip has three places left. Its API response looks just like a trip with ten.'),
      step(1, 'shared-contracts', 'Keep the existing answer', 'The API will keep the availability flag and add an optional count of remaining seats.'),
      step(2, 'group-tracker', 'Open the inventory ticket', 'The API ticket covers the count for one departure, including the moment it sells out.'),
      step(2, 'group-tracker', 'Open the website ticket', 'The travel site needs to show a count when present and keep its old wording when absent.'),
      step(3, 'group-build-order', 'Choose a release order', 'Ship the API first. Older travel pages must still work while the new site awaits release.'),
      step(3, 'group-workflow', 'Prepare both versions', 'The team saves old and new sample replies so the website developer can start right away.'),
      step(4, 'project-runtime', 'Separate the repositories', 'Each project gets its own branch and test history, even if its ticket number matches the other.'),
      step(4, 'work-claims', 'Assign the two changes', 'One developer owns the inventory update. Another takes the departure cards on the website.'),
      step(5, 'group-runner', 'Count the unbooked seats', 'The booking service subtracts nine reserved seats from twelve places on the morning dive.'),
      step(5, 'group-chat', 'Share a sample departure', 'The API developer sends the three-seat example to the website developer.', {
        message: message('API developer', 'Web developer', 'Morning has three seats. The afternoon boat still has six.')
      }),
      step(5, 'group-runner', 'Show the count by the time', 'Each departure card puts the remaining seats beside its time so families can compare trips.'),
      step(5, 'group-runner', 'Keep checkout in charge', 'The booking service checks inventory again before confirming a reservation.'),
      step(6, 'group-testing', 'Try the old travel page', 'The old page reads the new response and still shows Available for the morning trip.'),
      step(6, 'group-testing', 'Try the old booking API', 'The new page gets a reply without a count. It shows Available and leaves the number out.'),
      step(6, 'group-testing', 'Book the last seat elsewhere', 'On a test dive, one browser takes the last seat. The service declines the other browser’s booking.'),
      step(7, 'pr-evidence-check', 'Pair each build with its tests', 'The reviewer checks both pull requests against the same morning and afternoon departures.'),
      step(7, 'message-delivery', 'Check an empty departure', 'The reviewer opens the sold-out trip. The page treats a zero count as a missing field.', {
        rework: true, message: message('Reviewer', 'Web developer', 'Show Sold out for zero seats. Missing counts are different.')
      }),
      step(5, 'group-runner', 'Handle zero explicitly', 'The website checks whether the field exists before deciding how to display its value.', { rework: true }),
      step(6, 'group-testing', 'Compare zero and missing', 'Zero seats shows Sold out. An older response with only a positive flag still shows Available.', { rework: true }),
      step(7, 'pr-evidence-check', 'Check the updated cards', 'The reviewer inspects both cases on the new website commit against the same API build.', { rework: true }),
      step(7, 'review-policy', 'Approve both sides', 'Each repository has a current approval and passing checks for the old and new versions.'),
      step(8, 'merge-queue', 'Land the paired changes', 'The booking and website changes merge in their own repositories. The releases remain separate.'),
      step(9, 'release-manager', 'Roll out the API first', 'The new booking service reports three seats. The old website still shows Available.'),
      step(9, 'release-manager', 'Publish the departure cards', 'The travel site now shows three seats in the morning and six in the afternoon.'),
      step(9, 'group-testing', 'Find space for four', 'The family picks the afternoon dive. A test booking for four leaves two places on that trip.')
    ]
  }
];
