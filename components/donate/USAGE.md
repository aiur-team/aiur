# What can I spare?

Check your subscription in the official client. The first prompt uses your plan. If any exposed allowance is needed for your own work, spending is uncertain or you need a guaranteed reserve, use preview and reminders only.

| Reset in | Keep at least | Example left | Already donated | Available now |
| --- | ---: | ---: | ---: | ---: |
| 72 hours | 80% | 100% | 0% | 20% |
| 48 hours | 40% | 50% | 20% | 10% |
| 24 hours | 20% | 25% | 30% | 0% |

The default cap is 30% of each full allowance, across projects. It does not refill as the reset approaches. The main window sets the tier. A shorter or model-specific window can reduce the estimate or stop the session. Never add the percentages together.

## Choose your schedule

The table shows suggested defaults. Choose positive whole hours before reset, largest first. Before the first step the full allowance stays protected. Keep the reserve steady or reduce it at later steps. For example, these settings let you contribute throughout a weekly cycle.

```json
{
  "steps": [
    {"hours": 168, "protectPercent": 60},
    {"hours": 24, "protectPercent": 40}
  ],
  "reservePercent": 40,
  "maximumPercent": 25
}
```

Add those fields to your private readings. At 90% remaining and 10% already donated, up to 15 percentage points are available. At 65% remaining in the same tier, the reserve leaves only 5. A later day or a different project does not reset the 25% cap.

Choose when to check again. Refresh all readings after work settles. Include contributions from earlier work and review in `donatedPercent` until that particular window resets. If you cannot tell how much has been used, wait. The helper estimates allowance and checks a bounded work session. It cannot meter use or run a daily schedule for you.

## Read locally

- **Codex** — check [`/status`](https://developers.openai.com/codex/cli/slash-commands.md) and every limit in usage settings. [Credits](https://help.openai.com/articles/12642688) may be usable even with reload off.
- **Claude Code** — check [`/usage`](https://code.claude.com/docs/en/costs#when-the-usage-request-fails) and any separate model limits. Reject last-known values. Confirm [extra usage](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans) is unavailable.
- **Both** — verify the active plan, that all potentially consumed usage is spare, and that there are no spendable credits, auto-reload, paid fallback or competing unsettled charges. Never fetch tokens or ask for a screenshot. If the current model is ineligible, the donor can select a verified exact release in the official client or start `codex -m MODEL_ID` or `claude --model MODEL_ID` interactively. Check the new session against the existing setup grant and verify fresh usage. The helper does not launch sessions.

Save only these numbers and times outside the repository, privately readable by the donor. Replace the sample timestamps with **fresh UTC readings**. Include every other binding window, or `[]` only if none apply. Count donations across all projects since that window’s reset. Never invent missing values. If you read a window at another time, give it its own `observedAt`. Without one it uses the time at the top, so leave it out only if you read both together.

```json
{
  "observedAt": "2026-12-22T07:00:00Z",
  "paidFallback": false,
  "reset": "2026-12-24T07:00:00Z",
  "remainingPercent": 50,
  "donatedPercent": 20,
  "otherWindows": [
    { "observedAt": "2026-12-22T07:01:30Z", "reset": "2026-12-22T09:00:00Z", "remainingPercent": 55, "donatedPercent": 0 }
  ]
}
```

Optional keys are `reservePercent` for an extra floor, `maximumPercent` for a reset-wide cap and `steps` for an ordered schedule such as `[{"hours":48,"protectPercent":60},{"hours":24,"protectPercent":40}]`. Use whole percentages. A zero maximum stops starts. Keep the file and raw usage off GitHub.

```sh
node components/donate/donate.mjs preview < ~/usage.json
node components/donate/donate.mjs reminder < ~/usage.json > ~/donate.ics
```

The second command is optional. Import the file yourself for one display reminder at the next tier or reset. Remove the event to cancel. No model, worker or recurring timer runs. [Start contributing](SKILL.md#start-contributing) only under active contribution settings. Recheck every window with readings less than five minutes old. Stop within 15 minutes or ten minutes before the earliest reset, whichever comes first.
