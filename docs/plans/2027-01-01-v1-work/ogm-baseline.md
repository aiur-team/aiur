# The OGM starting point

**January 1, 2027 · [OGM revision 66ec606a](https://github.com/aiur-team/open-game-maker/tree/66ec606ae802601ffb2df816f8b29dfd3da74f6d) · [Consumer report](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8292212155) · [Operator checks](operator-checks.md) · [Voice review](../../product-review/VOICE-UPDATE.md)**

## What is in source

The OGM maintainer supplied the version list. I read each linked record independently and compared the bytes of **all 51 listed files** with the file digests at the pinned OGM revision. The 51 comparisons agreed. None of these reads ran a package, installed it or exercised a switch.

| OGM copy | Aiur revision | File comparisons | Use described by OGM |
|---|---|---:|---|
| [group-build-order](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-group-build-order/VENDORED.md) | [f119b2b6](https://github.com/aiur-team/aiur/tree/f119b2b68ecfdb97699afb5f1b73e8dc41b9641a) | 20 of 20 | Read-only, off by default |
| [attention-inbox](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-attention-inbox/VENDORED.md) | [6673c8ee](https://github.com/aiur-team/aiur/tree/6673c8ee5068a019071df5ac8a792f73b168c9e1) | 9 of 9 | Read-only, off by default |
| [ticket-details](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-ticket-details/VENDORED.md) | [ee3a47d8](https://github.com/aiur-team/aiur/tree/ee3a47d8d439e8b82e0e90edf229497fe1b5709b) | 9 of 9 | Read-only, off by default |
| [build-activity-board](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-build-activity-board/VENDORED.md) | [79524039](https://github.com/aiur-team/aiur/tree/7952403959df7a5ec0caf765104d9d88fb206599) | 13 of 13 | Read-only, off by default |
| [conversation](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-conversation/VENDORED.md) | `504e6659` | No digest list | Older message box |
| [build-order](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-build-order/README.md) | `eff1a4a9` | Reformatted | Older Build order view |

Each of the four V1 records also states an archive digest. The file comparison used the committed copies and their SHA-256 entries. It does not establish that an archive was rebuilt, that a deployment used those files or that no extra files exist. No automatic comparable check was reported by OGM.

## What a player can see

The [release check](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/tools/check-app.mjs#L20-L30) reads the app commit from `ogm-build.json`. It cannot establish the package digest or build-time switches. The existing dispatcher and writer stay in place. A picture of a native view with the same name cannot establish that the V1 comparison is active.

**Worked example** · OGM serves yesterday’s app commit again. Its release check passes. The operator has no record of the switch values for either build. Credit the earlier app revision. Keep the package restore, V1 usage and player behavior unknown.

## What to preserve before a future exercise

1. Identify the approved disposable target, app revision, original imports, switches, package digests, ordinary writer and a behavior to check before any change. Preserve both the original and intended versions.
2. Bind each new rating to its round and displayed option version only if the owner approves that change. Keep ambiguous earlier records unknown. Observe a Request and the resulting game change independently.
3. For any approved restoration, verify the same destination, recorded identities, switch values and served behavior. A native OGM restore remains a consumer result. The separate Aiur checks are [#9278](../../research/2027-01-01-v1-work/9278.md) and [#9343](../../research/2027-01-01-v1-work/9343.md).

The report adds evidence to [#10291](https://github.com/aiur-team/aiur/issues/10291). It changes no pin, configuration, writer or authority.
