# UI work starts from Claude Design

A ticket labelled `area:ui` or `role:ui`, or one that adds a user-facing
surface, is designed before it is built:

1. **Design.** A Claude session with Claude Design access (the Executor, or a
   Claude agent it starts) designs the change in the Aiur dashboard design
   artifact with the **Aiur** design system. It does not design a standalone
   page. It exports the source into the repo, usually `docs/design/<feature>/`.
2. **Link and approve.** The ticket body gets `Design: <export path>` and a link
   to the artifact. A human approves it by adding the `design:approved` label.
   Until both exist, dispatch holds the `todo` ticket (`design_required`).
3. **Build.** Any worker builds from the exported source with the shared
   `packages/aiur-style` components. Use an existing component, or add the
   missing one to the library; never copy one.
   `scripts/check-aiur-style-duplicates.mjs` flags copied brand colours and
   fonts. The PR body carries
   `Design: <export path>` (the path must exist) and `Components: <components
   used or added>`, and its screenshots are compared with the design. The `pr
   body` check fails a PR whose declared issue has a UI label and lacks either line.
