# Which revision is copied

**Superseded · 2026-12-18 · synthetic example.** “Fork copies the latest revision.” [Read the correction](#correction).

We assumed Fork looked up the latest revision when it ran. In [copy A](#copy-a), the pin and the latest revision coincided. Either rule would have produced the same sky.

## Correction

**2026-12-19.** In this example, Fork copied the **pinned revision `r17`**. [Copy B, record `B/1`](#copy-b) kept the pin fixed while the original advanced. A gold sky in the new project would have disproved this finding.

[Back to the superseded claim](#which-revision-is-copied). Cite the record at the Git commit you checked. If the claim and correction no longer link to each other, or if the record is missing, changed or inconsistent with the finding, report **unverified** and name the gap.

Revisit only [P’s fork recipe](#fork-recipe) and [Q’s review checklist](#review-checklist). The requirement for a distinct project ID stays unchanged.

## Fork recipe

Planner P used [the original claim](#which-revision-is-copied) to decide whether a creator must select the source again to include a late edit.

## Review checklist

Reviewer Q followed [P’s recipe](#fork-recipe) to decide whether the absence of that edit should fail review.

## Copy A

`A/1` · 2026-12-18 · Pinned `atlas@r17` with a blue sky and forked immediately. Separate reads found `copy-a@r17` and the original `atlas@r17`, both blue.

## Copy B

`B/1` · 2026-12-19 · Pinned `atlas@r17` with a blue sky. Saved a gold sky as `atlas@r18`, then forked without changing the pin. Separate reads found `copy-b@r17` with a blue sky and the original `atlas@r18` still gold.
