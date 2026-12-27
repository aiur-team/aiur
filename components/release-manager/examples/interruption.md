# Reconcile by deployment ID

**Offline simulation.** Use the [release check](../SKILL.md) after the initiating machine disappears. Repeat the lookup with the original key. Never resend the update.

Before sending, save the approved intent where a replacement operator can read it. For Orchard production, key `play-2` binds landed source `c2` to published digest `2`. Only test accounts on `/play` may reach B, instance `b-7`. The prior healthy deployment was `D1` at digest `1`. Digests are abbreviated.

## Controller transcript

| UTC | Observation | Decision |
| --- | --- | --- |
| 09:59:50 | The controller accepts `play-2` once, records ID `D2` and pins workload revision 12. | Reply lost |
| 09:59:55 | The sender times out. Its machine and local records are gone. | `held(unknown ID)` |
| 10:00:00 | A clean client reads the shared intent, rechecks the grant and reads complete history for that target. Page 1 has `D1`. The final page has the only match for B, `b-7` and `play-2`. | Recover `D2`, revision 12 |
| 10:00:05 | The status read below exits 0. `D2` is current and healthy. | `held(missing probe)` |
| 10:00:20 | Repeating the lookup returns `D2`. Actual traffic matches the approved exposure at serving revision 42. An independent ordinary session requests level 7 through `/play`. | Probe `P1` expects “Grove” |
| 10:01:00 | `P1` gets “Grove” from `b-7` at digest `2`. The grant and health checks still pass. Full controller and traffic history shows unchanged `D2`, exposure and serving revision 42 throughout the read. | `verified` for simulated B only |

The controller maps `D2` to this simulated Kubernetes read. Serving revision advances separately on every build or traffic change.

```text
kubectl --context=orchard-prod --namespace=game --request-timeout=5s rollout status deployment/play-b --revision=12 --timeout=4s
```

## Replay with one change

- **Missing or ambiguous history.** Hold for the controller owner on a missing page, zero matches or two matches. A passing probe for rollout `S` on A at digest `2` cannot identify B’s rollout.
- **Healthy predecessor.** Hold if `P1` fails or reports digest `1`, even with a matching registry record.
- **Stale revision.** Another operator’s `D3` at revision 13 takes over B during `P1`. Discard the result and hold. Never roll back from stale `D2`. A restore needs separate authority and a current controller revision.

Count one request for `play-2` across all replays, zero retries, rollbacks or promotions. A stays unchanged. Fleet success and incident recovery require independent evidence from the other targets.
