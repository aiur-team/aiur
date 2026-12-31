# Does the ship still fire while moving?

**A check after losing focus cannot tell you whether the controls dropped fire too early.** With one deliberately incorrect browser integration, all six route and input combinations moved correctly and ended with firing off. Every one stopped firing on the first move, before the player left the controls.

This is a follow-up to [the local creator journey](../creator-journey/README.md) and [the release check](../release-replay/README.md). The installed control code comes from the same disposable project and local Git merge. The browser, adapter, control display and proposed stronger check are test equipment. This is separate from a session with an Open Game Maker player.

## What a player could see

The browser received a press or tap at position 4. Two movements should reach position 6. Reading each animation frame twice must not double the movement. The beam and the pressed state must remain on through both moves, then switch off when focus leaves the flight controls.

[All 36 reads](reads.csv) · [Ticket decisions](decisions.json) · [Input handler](input.mjs) · [Browser assertions](observe.mjs)

| Installed bytes and browser behavior | Final position | Firing after both moves | Firing after leaving | Passed |
|---|---:|---|---|---:|
| Selected build, separate movement and release | 6 | Yes | No | 6/6 |
| Previous candidate, same handling | 6 | Yes | No | 6/6 |
| First patch | 8 | Yes | Yes | 0/6 |
| Selected build, combined operation on each frame | 6 | No | No | 0/6 |
| Selected build, forget previous frame | 8 | Yes | No | 0/6 |
| Selected build, ignore focus loss | 6 | Yes | Yes | 0/6 |

The old combined operation was designed to sample movement and release in one call. The deliberately incorrect adapter used it as a continuous update. That is a negative control for the host. The correct integration calls `advance` on the frame and `blur` when focus leaves. The public modules remained unchanged.

On desktop the browser held Space, pressed the right arrow twice and moved focus with Tab while Space was still down. In the two touch layouts it tapped Fire, tapped Move twice and tapped Pause. It measured the rendered ship, beam visibility and the button's accessible state as well as the duplicate frame samples. The routes were `/play` and `/practice`. Chromium used 1440 × 900, 390 × 844 and 844 × 390 viewports. The touch layouts used emulation.

## Which results could count?

Before measuring, [a new local contract](agree.mjs) changed the two live outcomes to version 2 and retained the earlier landing. [The judge](judge.mjs) derived the expected commit and package identity from the original release, required all three contexts per route, then called the installed Tickets package.

Only **one of nine** evidence sets met this proposal. The previous candidate played properly but lacked the selected change. The first patch had the wrong build and the wrong behavior. Neither could establish delivery. The same applied when just practice lost the beam early. Missing one orientation or mixing builds on the same route left the affected outcome unknown.

Previous evidence could not discharge the new agreement, and the new observations could not rewrite the original one. The prior closure receipt was preserved. The revised agreement was a local simulation. The caller supplied the simulated deployment and audience, selected the check and bound each browser receipt to its route and build. No real issue, project record or delivery setting changed.

## Repeat from a trusted checkout

Use [the package test tools](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/TESTING.md#check-a-package) in a clean V1 checkout at `d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b`. Put this folder beside `creator-journey`, `release-replay` and `review-restart` outside the checkout. Review the sources before use. Supply absolute paths. This exercise used Linux x64, Node 24.22.3, npm 11.19.1, Playwright 1.62.1 available to Node via the tool environment, and Chromium 156.0.8078.79 at `/usr/bin/chromium` or the `CHROMIUM` override.

```bash
(cd "$EVIDENCE" && sha256sum -c evidence.sha256)
out=$(mktemp -d)
bash "$EVIDENCE/replay.sh" "$out/run"
```

[Replay](replay.sh) builds and installs the 22 local packages, runs the original journey and supplies all browser responses from local files. No remote URL is contacted by the fixture. It writes the individual traces, local agreement and nine screenshots under `$out/run/browser`. The repeated run took 120 seconds and reproduced the decision files byte for byte. Eight screenshots were identical. In the remaining desktop control, 23 pixels differed by one color level near a rounded edge. The observed behavior agreed.

To make the optional, self-contained flight control display with four switchable input handlers, use the workspace left by the replay. This display is for manual exploration. The measured page is [flight.html](flight.html).

```bash
export TMPDIR="$out/run/tmp"
cd "$out/run/consumer"
cp "$EVIDENCE/demo.mjs" .
node demo.mjs "$out/run/browser"
node "$EVIDENCE/try-demo.cjs" "$out/run/browser"
```

Open `Flight-check.html` from the browser output folder in a browser that supports import maps. The two independently generated HTML files matched. The companion test exercised the selector, controls and reset in all three sizes using an offline document response. Direct local-file navigation was unavailable in the managed test browser.

## Limits

This exercise checks two browser routes against installed package bytes. It does not establish device behavior, a player session in OGM, a production rollout, background monitoring, or comfort during actual gameplay. It uses focus leaving the control group. Losing focus at the operating system level, interruption during play and additional browser engines still require separate observations.
