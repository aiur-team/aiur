# Workflow per request

> Copied on 2026-12-15 from Kevin's Claude artifact of the same name (last updated 2026-12-08) so agents without Claude access can read it. Interactive parts are flattened to text. It is a point-in-time document; check the repo for what has changed since.

The artifact is a clickable Open Game Maker (OGM) UI prototype. It opens on the chat screen of *Blobs vs Blocks* with the per-request workflow shown (`?screen=chat&game=blobs&wf=1&req=small`). The same page also carries the Usage view (core #2158), the Settings redesign (core #2041) and the menu family prototype (core #2155, #2156, #2161) it is built on; each is reachable from the prototype's review controls and is written out below. Notes in italics or quoted under "Design notes" are the page's own code comments.

---

## 1. Per-request workflow in chat (core #2159)

Design note (Kevin, 2026-12-08): the agent sizes each request. A quick fix is just built (sparkle icon); a larger one runs mock → prototype → build (flow icon). An icon sits between the thread and the composer; tapping it opens the diagram and a **Quick fix / Full workflow** toggle. Switching posts a line in the chat and the agent replies, so it can change its tickets and plan.

Design note (Kevin, 12-08): "the review workflow is chosen per request in chat (#2159), not a global setting."

URL state: `?screen=chat&wf=1` `&req=small|large` `&wfx=1` (panel open) `&sw=1` (after a switch).

### Requests

| Ask | You say | Agent replies | Agent's sizing |
|---|---|---|---|
| Small ask | Make the jump a little higher. | Raising jump height by 10%. Building it now. | Quick fix |
| Large ask | A rival character for Snivel. | I'll mock three rivals for you to pick from, then prototype the winner before building. | Full workflow |

### Modes

| Mode | Icon | Indicator colour | Stages | You review after |
|---|---|---|---|---|
| Quick fix | sparkle | yellow | Build → Check | Build |
| Full workflow | flow (three rising bars) | blue | Mock → Prototype → Build → Check | Mock, Prototype, Build |

The workflow diagram: "agent works a step, then you test it: each eye sits after its step, staggered on the top lane." Two lanes: **You** (top, purple person avatar) and **Agent** (bottom, agent icon). The agent lane holds every stage on a track; an orange eye on the top lane sits just after each stage you review. Build always ends in your review; Check has no review.

### Switching mode

Choosing the other mode in the toggle posts a system line in the thread (the mode's icon and label) and the agent replies:

- **Switched to Quick fix:** "Switching to a quick fix: no mock or prototype round. Building it directly; you review the result."
- **Switched to Full workflow:** "Switching to the full workflow: I'll mock it first and send you a card, then a playable prototype before the build."

### Stills shipped with the artifact

1. `01-quick-fix-indicator` (390×844): small ask in chat, with the yellow sparkle indicator above the composer, panel closed.
2. `02-quick-fix-open` (390×844): small ask with the panel open: Quick fix selected; diagram Build → Check with one eye after Build.
3. `03-switched-to-full` (390×844): small ask after switching: system line "Full workflow", the agent's switching reply, Full workflow selected; diagram Mock → Prototype → Build → Check with eyes after Mock, Prototype and Build; blue flow indicator.
4. `04-large-ask-full-open` (390×844): large ask ("A rival character for Snivel.") with Full workflow selected and the same four-stage diagram.
5. `05-large-ask-landscape` (844×390): the same large ask in landscape.

*The composer in each still has: Attach files, Message field, Read replies aloud, Hold to talk, Talk live, Send.*

### Superseded sketch (still in the page's files, not shown)

An earlier version of the same idea, replaced by the section above: "per-request workflow (sketch): chosen at send time, defaults to the account's Review setting." The chat showed the agent saying "Snivel is on the roster. What next?" with "A rival character for Snivel" typed in the composer. A sheet above the composer offered three workflows, each with a small two-lane diagram (Mock, Prototype, Build, Check):

| Option | Reviews | Note |
|---|---|---|
| Final | Build only | |
| Mock → prototype → final | Mock, Prototype, Build | marked **Default** |
| Full design | Mock, Prototype, Build | Mock review offers several options, badged "A–E" |

"While text is typed, the voice orbs give way to the workflow chip (Send stays)": Hold to talk and Talk live were removed, and a workflow chip (eye icon with a count of review stops: 1 + gates on) appeared after Attach files.

---

## 2. Usage view (core #2158)

On the #2041 settings base. URL state: `?screen=usage` `&role=creator|admin` `&open=minerals|gas` `&usd=1` (admin dollars) `&deps=1` (aiur dependency overlay).

Source of the numbers: "Readings are aiur's `GET /api/v1/capacity` and `/api/v1/usage` as observed 2026-12-08 10:44Z on the NUC (instance e110d74831); Gas from OGM's own fal ledger, ElevenLabs and OpenRouter readings." Values are "% remaining"; unknown is shown as "?" (or "–" in a tile). Times are shown in America/Los_Angeles.

### Headline tiles

"Minerals pools the accounts work can move between; Gas is the tightest known paid balance."

| Tile | Headline | Rule | Subline |
|---|---|---|---|
| Minerals | 35% | average of the known rows | next reset: Wed, 11:37 PM PST |
| Gas | 28% | lowest known row | (no reset); admin with dollars on: $72.27 / $100 |

Tapping a tile opens its rows below:

**Minerals**

| Row | Account | Left | Resets | Flags |
|---|---|---|---|---|
| Claude | second | 90% | Fri, Dec 11, 1:00 AM PST | |
| Claude | default | 13% | Thu, Dec 10, 5:00 PM PST | |
| Codex | gamebuilder | 3% | Wed, Dec 9, 11:37 PM PST | Paused; 10 min old |

**Gas**

| Row | Account | Left | Admin dollars |
|---|---|---|---|
| Images | fal | 100% | $0 / $9 |
| Voice | ElevenLabs | ? (unknown, dashed meter) | |
| OpenRouter | key | 28% | $72.27 / $100 |

Admins get a **$** button in the header to show dollars instead of percentages.

### Effort (right column)

Model, then that model's own effort steps; "pips = Minerals it draws" (1 to 4 pips, rising with effort).

| Model | Sub-label | Effort steps |
|---|---|---|
| Claude | | low, medium, high, max |
| Codex (selected) | gpt-6.1-terra | low, medium (selected), high, xhigh |

Switching model keeps the same step position.

### Entry points

- **Settings:** the Resources row becomes **Usage** with a chip: Minerals 35%, Gas 28%.
- **Edit-mode menu:** a Usage row with the same chip, above the quiet buttons.

### aiur dependency overlay (review only)

With `deps=1`, every part that depends on aiur gets a dashed yellow outline and a label:

| Part | Label |
|---|---|
| Usage tiles and rows | aiur usage + capacity |
| Workflow sheet | aiur Workflows |
| Effort (model + effort) | aiur model + effort |

---

## 3. Settings redesign (core #2041)

Built on the menu family base; adds full pages and refines the game tools. URL state: `?screen=settings|resources|activity|chat` `&state=full|idle|error` (activity) `&edit=name` (settings) `&menu=start` (Game Options at the start of an Endless run) `&tool=versions|activity|access&open=<main|v13|order|done|other>` (row expanded in place) `&vis=private|soon|live` (Versions visibility).

### Settings page

"One level, rows on the page ground, no card-in-card."

- Profile: avatar "K", name field "Kevin" with an inline confirm button that "never leaves the row"; email line under the name.
- Text size slider (A … A, 80–160%, step 10). "One text-size slider, shared with in-game Accessibility."
- Touch buttons: Left / **Right** (selected).
- Rows: **Resources** (64% minerals · 38% gas), replaced by **Usage** in section 2; **Activity** (3 working · 2 need you).
- **Sign out.**

### Conversation page

"Talk live and Read replies aloud are composer actions, not settings."

- You: "Make the blobs stick together again when they touch."
- Agent: "Restoring the approved faces and the joins from v12. I'll send a clip when it plays."
- Composer: Attach files, Message, Read replies aloud (toggle, on), Hold to talk, Talk live, Send.

### Resources page (`GET /energy`)

"What's left to build with; the Catalog is the asset library."

| Item | Value | Resets |
|---|---|---|
| Minerals | 64% | Mon |
| Gas | 38% | Dec 15 |
| New games | 2 / 3 | Mon |
| Edits | 17 / 25 | Mon |
| Voice | 78% left | |
| Images | 29% left | |

Build quality: Save / **Balanced** (default) / Best.

### Activity overview

"One card per game; zero workers is one line; an error is its own red card."

**Blobs vs Blocks** (2 working · 1 need you)

| Job | State |
|---|---|
| Snivel on the roster | Working |
| Versus board frames | Needs you |
| Restore approved blob faces | Working |

Art: Versus board · round 3; Anime title card; Landscape board.

**Goblin Cellar** (1 working · 1 need you)

| Job | State |
|---|---|
| Floating movement stick | Working |
| Stairs backed against walls | Needs you |

Art: Floor 2 stairs; Cellar cover; Stick test.

Other states:

- **Idle:** "Nothing running".
- **Error:** red card "Goblin Cellar didn't load" (Activity service · 502) with a Retry button, followed by the Blobs card.

Each job opens the chat.

### Game Options at the start of a run (Endless)

"Blobs reads both only when a solo run starts." "The run-start sheet sizes to its content and has no back: it opens before a run, not inside the pause menu."

- Pieces: **Blocks** (tetromino, default) / Blobs (colour-pair) / Both (alternating).
- Starting level: stepper, 1–10, starts at 1.
- Play.

### In-game Accessibility (refined)

Text size (the shared slider); Reduce motion, Reduce flashing (switches); Screen shake 60%, Effect intensity 100% (sliders).

### Game tools, refined

Tool tile sublines: Activity "2 working · 1 needs you"; Versions "v14 live" (Goblin Cellar: "v16 live"); Access "5 people"; Settings.

**Versions** — "one chronological list; a row expands in place to its actions." Visibility at the top: Private / Soon (Coming soon) / **Playable** (default). For Blobs vs Blocks (major version 14):

| Row | Subline | Actions when expanded |
|---|---|---|
| Main | build 14.3 · tested 20 min ago | Play main (Newest build, not live yet); Publish (Players get build 14.3 as v15); New version (A copy to try ideas apart from main) |
| v14 — Live | Today · Snivel joins the roster | Play v14 (Exactly what players had) |
| v13 | Dec 5 · Versus board frames | Play v13 (Exactly what players had); Roll back to v13 (Players get v13 again, as v15) |
| v12 | Dec 3 · Restores v10 | Play v12; Roll back to v12 (as v15) |
| v11 | Nov 30 · Anime title card | Play v11; Roll back to v11 (as v15) |
| v10 | Nov 28 · Two-player join | Play v10; Roll back to v10 (as v15) |
| Other versions | Version 2 · Faces test | Edit Version 2 (Builders stay on main); Play Version 2 (Its newest build) |

**Activity**

- Reviews row with badge 3 (opens the chat).
- Blobs jobs: Versus board frames (Needs you); Snivel on the roster (Working); Restore approved blob faces (Working). Goblin Cellar jobs: Stairs backed against walls (Needs you); Floating movement stick (Working); Shield shatter on the boss (Working).
- **Build order** (4 next): 1. Two-player join; 2. Phone Endless tap; 3. Blobs trailer; 4. Snivel versus row.
- **Completed** (12 done · 1 cancelled): Two-player join (Done); Anime title card (Done); Old forest menu (Cancelled).

**Access** — each person gets Hidden / Can play / Can edit; the owner has no control.

| Person | Role |
|---|---|
| Kevin | Owner |
| (a named collaborator) | Can edit |
| QA Reviewer | Can play |
| Guest from the family invite | Hidden |
| (a named guest) | Can play |

**Settings** — game name field only.

**Blobs vs Blocks controls (refined)**

| Action | Main | Second |
|---|---|---|
| Move left | ← | A |
| Move right | → | D |
| Soft drop | ↓ | S |
| Hard drop | Space | |
| Rotate | ↑ | X |
| Rotate back | Z | |
| Hold | C | Shift |
| Use | E | |
| Confirm | Enter | |
| Back | Backspace | |

---

## 4. Menu family prototype (core #2155, #2156, #2161)

"State lives in the URL so every still is reproducible": `?screen=play|select|edit|edges` `&game=blobs|goblin` `&theme=light|dark` `&edge=current|refined` `&editor=1|0` `&menu=root|more|controls|a11y|credits|bug|versions|activity|access|settings` `&sound=1` `&cog=1` `&tool=<name>` `&zoom=2` `&ui=0`.

Palette from `apps/web/src/tokens.css` and `docs/design/ogm-glass/tokens.json`. Light theme: "the approved Blobs pause material (white 14 % glass, white 34 % edge, white ink over the dimmed game)." Dark theme: "the same family on the dark .glass-controls fill (#1578), cream ink." Refined edge: "brighter top and bottom, darker sides." Orbs are icon only, with words in the aria-label.

### Games

| Game | Version | Plays |
|---|---|---|
| Goblin Cellar | 16.0.0 | 19 |
| Blobs vs Blocks | 14.2.0 | 42 |
| RestoreBound | 1.4.0 | 12 |
| Dusk Helm | 3.1.0 | 7 |

(Listed in that order on the select screen.)

### Pause menu (play and edit share it)

- **Play:** Resume; Restart, Leave; quiet buttons: Sound, Edit (editors only), Report a bug, More.
- **Edit:** Play; Restart, Leave; game tool tiles (Activity, Versions, Access, Settings); Usage row (section 2); quiet buttons: Sound, Report a bug, More.
- **Sound** grows the same panel downward: Music 70%, Game effects 85%, Mute, Haptics (on). "The panel's top edge stays put so Sound grows it downward only; the root is centred."
- More, its pages, the bug report and the game tools "replace the contents of the same-sized panel", with a Back button.
- **More:** Controls, Accessibility, Credits.
- **Controls:** "one row per action, two fixed-width binding pills" (Action / Main / Second); tap a pill, then press a key to rebind (Escape cancels).
- **Report a bug:** "What went wrong?" field; Screenshot of the game with an Attach switch (on); Send.
- Keyboard: Escape opens the menu, goes back, or resumes.

**Goblin Cellar controls**

| Action | Main | Second |
|---|---|---|
| Move up | W | ↑ |
| Move down | S | ↓ |
| Move left | A | ← |
| Move right | D | → |
| Attack | J | Click |
| Block | K | Right click |
| Interact | E | Enter |
| Potion | Q | — |
| Pause | Esc | P |

**Credits** ("a movie-credits list")

Blobs vs Blocks:

| Asset | License | Credit |
|---|---|---|
| [KayKit Forest Nature Pack](https://kaylousberg.itch.io/kaykit-forest) | CC0 | Kay Lousberg · trees, rocks and the grove |
| [KayKit Character Animations](https://kaylousberg.itch.io/kaykit-character-animations) | CC0 | Kay Lousberg · rig and moves for the fighters |
| [Music Loops](https://kenney.nl/assets/music-loops) | CC0 | Kenney · menu and match music |
| [Casino Audio](https://kenney.nl/assets/casino-audio) | CC0 | Kenney · chips and stack sounds |
| [Impact Sounds](https://kenney.nl/assets/impact-sounds) | CC0 | Kenney · squish and land hits |
| [Fredoka](https://fonts.google.com/specimen/Fredoka) | OFL | Fredoka Project Authors · type |

Goblin Cellar:

| Asset | License | Credit |
|---|---|---|
| [Mini Dungeon](https://kenney.nl/assets/mini-dungeon) | CC0 | Kenney · walls, floors, stairs and chests |
| [RPG Audio](https://kenney.nl/assets/rpg-audio) | CC0 | Kenney · footsteps, doors and loot |
| [Music Loops](https://kenney.nl/assets/music-loops) | CC0 | Kenney · cellar music |
| [Effekseer samples](https://effekseer.github.io/) | CC0 | Effekseer · sword and spell effects |
| [Leartes Sfx Warzone](https://www.fab.com/sellers/Leartes%20Studios) | Owned | Leartes Studios · boss impacts |
| [Fredoka](https://fonts.google.com/specimen/Fredoka) | OFL | Fredoka Project Authors · type |

### Game tools

"One component for the select cog and the edit menu": tiles that open a component in place.

### Game select (games list, from `prototypes/ogm-glass/GamesList.html`)

- Cover art per game; the selected game expands with title, "v<version> · <plays> plays", **Play**, **Edit**, a settings cog (opens the tool tiles in place) and a close button.
- Landscape: covers on the left, the opened game on the right.
- "Restrained Apple TV tilt toward the touch (#2161); off with Reduce Motion", with a moving highlight.
- Leave in the pause menu returns here with the game selected.

### Edge comparison (#2156)

"The iOS capture shows a round button over a two-button capsule: the same pair in OGM glass." Columns: iOS (reference capture, light or dark) / Current / Refined, for the Close + Edit/Share pair; then Current vs Refined for a Button (Restart), a Card (game cover) and a Menu (Resume, Leave). Zoom 1× or 2×.

### Prototype review controls

A floating review sheet (prototype only, hidden with `ui=0`) switches: screen (Select, Play, Edit, Edges, Settings, Resources, Activity, Chat, Usage); game (Blobs, Goblin Cellar); theme (Light, Dark); edge (Current edge, Refined edge); Editor / Player; zoom on Edges; Activity state (full, idle, error); Chat / Chat + workflow; Creator / Admin; Design / aiur deps; Small ask / Large ask.

---

## Appendix: earlier values in the code, replaced before display

The base menu family set these, and the Settings redesign replaced them:

- Tool sublines: Activity "2 working"; Versions "v14"; Access "4 people".
- Versions: v14 today (Live), v13 2 days ago, v12 Dec 3, v11 Nov 30, each with Play and (except live) Make live.
- Activity (Blobs): Snivel on the roster (Working), Versus board frames (Needs you), Restore approved blob faces (Working), Two-player join (Done). Goblin Cellar: Shield shatter on the boss (Working), Stairs backed against walls (Needs you), Floating movement stick (Working), Chest opening on floor 2 (Done).
- Access: four people, Kevin and a named collaborator Can edit, QA Reviewer Can play, Guest from the family invite Hidden.
- Game Settings tool: Name field plus a "Listed in Games" switch (on).
- Accessibility: Text size 80–160% slider, Reduce motion, Reduce flashing, Screen shake, Effect intensity.
- Blobs vs Blocks controls: Move left ← / A; Move right → / D; Rotate ↑ / W; Soft drop ↓ / S; Hard drop Space / —; Hold C / Shift; Pause Esc / P.
