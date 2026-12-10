# Build page feature rows (#8768, slice 2)

Claude Design source: the **Aiur Dashboard** project, file
[`Build feature rows.html`](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Build+feature+rows.html).
Like slice 1 ([`../build-priority-queue`](../build-priority-queue/README.md)), it borrows the
dashboard artifact's tokens and shell CSS, and renders every frame with verbatim copies of the
shipped `thumbHTML`, `detailHTML` and `priorityHTML` from `src/priv/static/build-home/priority.js`.
The mock images in the frames are placeholders.

`build-feature-rows.html` is the exported source. Open it inside the design project; it reads
`assets/build.css` and `Aiur Dashboard.html` from there.

| Image | Case |
| --- | --- |
| `feature-rows-sheet-dark.png`, `feature-rows-sheet-light.png` | All seven frames: feature rows, feature open, drag over, move pending, read-only, unavailable, 390 px |
| `feature-rows-dark.png`, `feature-rows-light.png` | Rows with an image, no image yet, and imagery unavailable |
| `feature-open-dark.png`, `feature-open-light.png` | The click-through: every image, then the feature's tickets |
| `feature-rows-390-dark.png`, `feature-rows-390-light.png` | 390 px: Kind and the bar hide, the image shrinks |
