// Recorded browser smoke suite durations in seconds: the slowest of 11 ci runs on main and merge_group
// (2026-10-18, runs 39094806634..39100789804). check-browser-smoke-shards.mjs sums them per shard
// and fails when a shard passes 75% of its budget or runs a suite missing here. Refresh from a shard log's
// "suite durations" lines when a suite grows or a new one lands.
// The shard runner runs `fixture:preflight` (mix compile) before its suites, inside the same deadline;
// run 39100789804 spent 80-120s per shard outside its suites.
export const preflightSeconds = 120
// Job time outside the runner's deadline: check-browser-smoke-shards.mjs requires the browser job's
// timeout-minutes to cover setupSeconds + budgetMs + tailSeconds. Run 39738103754, under runner saturation,
// spent 576s in setup before shard 3/8's runner started (apt-get 163s, layout assets 301s); shard 5/8's
// post-suite visual regression took 60s.
export const setupSeconds = 600
export const tailSeconds = 120
export const recordedSeconds = {
  // Local run (2026-12-08): two account-row cases, 8.1s whole command, rounded up; refresh from CI.
  'test:browser-suite -- build-home-usage-accounts': 12,
  // Governed local run (2026-11-01): completed tint matrix took 52.2s; rounded up for startup variance.
  'test:browser-suite -- build-home-completed-tint': 60,
  // Governed local run (2026-10-30): 38.557s whole command including fixture startup; refresh from CI.
  'test:browser-suite -- build-home-native-hold': 39,
  'test:projects-home-model': 5,
  'test:gateway-state': 5,
  'test:gateway-state': 5,
  'test:browser-suite -- build-home-projects': 30,
  'test:browser-suite -- build-home-gateway-view': 30,
  // #7319 local two-case run: 21.1s, plus fixture/startup margin; refresh from the first CI shard log.
  'test:executor-view': 60,
  // Local run (2026-10-30): one focused tab-preservation case, rounded up with fixture startup.
  'test:browser-suite -- build-home-running-ticket-timeline': 12,
  // Governed local run (2026-10-30): expanded 11-case suite took 31.029s including fixture startup; refresh from CI.
  'test:browser-suite -- build-home-conversation-live': 32,
  // Governed local run (2026-11-01): three 390px cases in 18.7s plus fixture startup; refresh from CI.
  'test:browser-suite -- build-home-mobile-composer': 30,
  // CI run 41385779395, shard 7: two breakpoint cases completed in 8.6s.
  'test:browser-suite -- build-home-conversation-breakpoints': 9,
  // Governed local run (2026-10-28): 29.779s whole command including fixture startup; refresh from CI.
  // Governed local run (2026-10-28): 35.65s including fixture startup; two browser cases in 19.5s.
  'test:conversation-view': 36,
  // Governed functional run (2026-10-23), including startup: 57.170 seconds.
  'test:build-home-unfiled': 58,
  'test:parity': 16,
  // Governed local run (2026-10-25): 86 accessibility cases completed in 7.5m with four workers; rounded up.
  'test:build-home-a11y': 460,
  // 18 functional cases: 2.4m plus six units and startup margin (2026-10-24).
  'test:build-home-features': 160,
  // #3166 local run (2026-10-21): six control cases 36.6s; four parity cells 133.1s.
  // Include startup margin; refresh these provisional bounds from the first CI shard log.
  'test:browser-suite -- build-home-agent-control': 50,
  // #3159 local acceptance (2026-10-21): 10 helper cases in 0.49s; 2 browser cases in 8.5s.
  // Rounded up; refresh from the first CI suite-duration log.
  'test:build-home-estimate': 1,
  'test:build-home-estimate-browser': 9,
  // CI run 39616972873 (2026-10-21), jobs 119280971812/119280971969:
  // document functional 43.8s and parity 150.5s suite wall time, rounded up.
  'test:build-home-modal-doc': 44,
  // Green PR #5016 CI run 39273221105, head 6ed6d40de039efe1efedc30e9948090ec98a0881.
  // Whole-command wall times from completed shard logs, rounded up (not test-time sums).
  // Job 118131038618 (shard 8/9): 0.5s.
  'test:build-home-chains-unit': 1,
  // Job 118131038618 (shard 8/9): 132.3s.
  'test:build-home-chains': 133,
  'test:browser-suite -- build-home-dictation-lifecycle': 11.1,
  'test:browser-suite -- build-home-composer': 23.3,
  // Job 118131038510 (shard 2/9): 28.7s.
  'test:browser-suite -- build-home-chains-states': 29,
  // #7686 local estimate: touch suite (three viewports plus pan/pinch cases) with fixture startup; refresh from the first CI shard log.
  'test:browser-suite -- build-home-touch': 40,
  // Local estimate (loaded host ran 234s; CI hosts run the home suites about 2x faster); replace from its first shard log.
  'test:browser-suite -- build-home-performance': 150,
  // Local governed run: 11 cases in 139s including fixture startup; rounded up.
  'test:build-home-performance': 150,
  // CI run 39590874795 (2026-10-21), full suite wall times including fixture startup:
  // shards 5/8/7 measured modal 30.9s, parity 122.8s, motion 25.6s; round each up.
  'test:build-modal': 31,
  'test:build-modal-motion': 26,
  // Same run, shard 7/job 119192841077: all 14 conversation cases passed; 163.6s wall time.
  'test:build-home-conversation': 165,
  // Local complete run for the new Fit endpoint check took 17s; reserve 25s for fixture variance.
  'test:browser-suite -- build-home-chains-fit-endpoints': 25,
  // Local governed run (2026-11-06): 5 cases in 4.6s, 12.3s whole command including fixture startup;
  // rounded up. Refresh from the first CI shard log.
  'test:browser-suite -- build-home-build-order': 15,
  // node --test, 7 cases in 0.4s locally (#3163); rounded up.
  'test:build-home-conversation-events-unit': 1,
  // Governed core commands (2026-10-18): 31 cases in 518s; 32 cases on 2ed995a67 in 445s.
  // Keep the slower observed bound; wall timings include fixture startup and build-gate wait.
  'test:build-home-gantt': 518,
  // CI run39148293958 (d9ee8e071), job117736821220: actual suite wall seconds.
  'test:build-home-now-band': 44.7,
  // #3168 local idle run (no CI shard log yet; pre-handoff blocks shards): 7 cases, 99s wall incl. fixture boot.
  'test:browser-suite -- build-home-command': 99,
  // CI run 39758422723, shard 5/8: duration read from its suite log.
  'test:browser-suite -- build-home-live-top': 10,
  // #7446 local run (no CI shard log yet): 2 cases, 10 repeats took 108s wall incl. fixture boot.
  'test:browser-suite -- build-home-live-band-scroll': 30,
  // #7758 local run (no CI shard log yet): 8 cases took about 40s with fixture boot.
  'test:browser-suite -- build-home-live-band-pin': 45,
  // PR #4805 suite-duration logs (2026-10-18): units/browser from run 39093008001 at ea5f25e39.
  // Parity uses the latest green run 39093008001 at ea5f25e39 (102.5s).
  'test:build-home-edges-unit': 0.2,
  'test:build-home-edges': 111.4,
  'test:home-css-ci': 5,
  'test:admission': 1,
  'check:elk': 1,
  // Same run, shard 3/job 119192840906: 26 exporter tests + 29 URL goldens; 29.2s wall time.
  'check:build-home-fixtures': 30,
  'test:build-home-protocol': 1,
  'test:build-home-now-state': 1,
  'test:harness': 7,
  'test:smoke': 18,
  'test:command-answer': 20,
  'test:build-index-live': 20,
  'test:build-home-assets': 14,
  'test:build-home-layout': 33,
  'test:shell': 34,
  'test:shell-chrome': 37,
  'test:shell-width': 62,
  'test:command-history': 15,
  'test:build-order': 6,
  'test:experiments': 15,
  'test:time-brush': 8,
  'test:layout': 24,
  'test:ticket-context': 17,
  'test:browser-suite -- build-home-executor-voice-comparison': 30,
  'test:voice-input': 38,
  // Local governed run (2026-10-29): 39s whole command; 14 Node + 13 browser cases (19.5s).
  'test:voice-drawer': 40,
  'test:provider-meters': 14,
  'test:streamdeck': 59,
  'test:streamdeck-flow': 13,
  'test:palette': 16,
  'test:tokens': 27,
  'test:build-home': 89,
  'test:build-home-motion': 508,
  'test:build-home-offline': 12,
  'test:build-home-render': 190,
  'test:build-home-columns': 636,
  'test:build-home-tools': 289,
  'test:build-home-span': 22,
  'test:build-home-cards:1': 133,
  'test:build-home-cards:2': 269,
  'test:build-home-cards:3': 220,
  'test:build-home-cards:4': 298,
  'test:build-home-list-unit': 1,
  // Local browser-suite run on f1631fd43 took 6.3s; rounded up conservatively.
  'test:browser-suite -- build-home-grain-animation-capture': 7,
  // Usage: CI job 117605146944 reported 268.0s; round up conservatively.
  'test:build-home-usage': 269,
  // Run 39091360816, job 117578322274: agents took 21.8s (rounded up).
  'test:browser-suite -- build-home-agents': 22,
  'test:browser-suite -- build-home-list': 26,
  // Local browser-suite run (2026-12-10): four cases with fixture startup; rounded up.
  'test:browser-suite -- build-home-priority': 20,
  'test:browser-suite -- build-home-mobile-fit': 12,
  // MP-E8-C12-T04 local governed run (2026-10-22): 16 cases, 327s wall incl. fixture startup.
  // Refresh from the first CI shard log.
  'test:browser-suite -- build-home-phone': 330,
  // CI run 46180837095 shard 1/9 (2026-11-28): three cases in 2.6s, ~8s with fixture startup; rounded up.
  'test:browser-suite -- build-home-slow-read': 12,
  'test:browser-suite -- build-home-states': 9,
  'test:browser-suite -- build-home-states-e2e': 15,
  // Local functional harness timing (2026-10-18): 130.4s.
  'test:build-home-filters': 131,
}
