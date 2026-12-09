# Push relay

The standalone relay in `packages/aiur-push-relay` accepts opaque sealed notifications
and sends APNs alerts over HTTP/2. Deploy it separately from the daemon. Configure TLS
before exposing the relay publicly.

## Apple credentials

Set these in the relay process environment, then restart the relay:

| Variable | Value | Default |
| --- | --- | --- |
| `AIUR_RELAY_APNS_TEAM_ID` | Apple developer team ID | None |
| `AIUR_RELAY_APNS_KEY_ID` | APNs signing key ID | None |
| `AIUR_RELAY_APNS_KEY_FILE` | Path to the P-256 `.p8` private key, file mode `0600` | None |

Missing, unreadable, invalid or incorrectly permissioned credentials disable APNs.
`GET /healthz` then reports `"apns":"unavailable"`; APNs handle registration returns
`503 provider_unavailable`. Store health still determines the health endpoint's HTTP
status. FCM registration is unavailable until its service account is configured.

Configure `AIUR_RELAY_APP_TOPICS` and a JSON fallback pin in
`AIUR_RELAY_FALLBACK_<APP_TOPIC_SLUG>` for each topic. The relay uses that pin for
every visible alert and never uses caller-supplied alert text. Full startup and HTTP
examples are in the package README.

The handle environment selects Apple's sandbox or production host. Provider JWTs
refresh every 40 minutes; an expired-token response triggers one refresh and retry.
Unregistered or invalid device tokens mark the handle gone, making later sends return
`410`.

Throttling returns a 60-second retry hint; transport and server failures return
a 5-second hint. Retry scheduling is not yet supplied by this package.

Apple sandbox acceptance with real credentials is a separate deployment check.
Keep signing keys outside Git and do not expose tokens or sealed content in logs.

## Firebase credentials

Set `AIUR_RELAY_FCM_SERVICE_ACCOUNT_FILE` to a Firebase service-account JSON file with no
group or world permissions, then restart the relay. Keep the file outside Git and restrict
access to the relay process.

Missing credentials report `"fcm":"unconfigured"`; invalid credentials report
`"fcm":"degraded"`. Handle registration and sends return `503 provider_unavailable`
until credentials load.

FCM sends sealed data only, without notification text. Priority and TTL follow the envelope;
unregistered tokens mark the handle gone.

## Abuse limits

Limits use persistent SQLite token buckets and are applied per handle or source IP:

| Environment variable | Default | Behavior |
| --- | ---: | --- |
| `AIUR_RELAY_SEND_PER_HOUR` | `60` | Send tokens refilled per handle per hour |
| `AIUR_RELAY_SEND_BURST` | `10` | Maximum immediate sends per handle |
| `AIUR_RELAY_HANDLES_PER_IP_HOUR` | `20` | Handle creation burst and refill per source IP |
| `AIUR_RELAY_LOG_RETENTION_DAYS` | `7` | Metadata-only send-log retention; values above `7` prevent startup |

An exhausted limit returns HTTP `429` with `{"error":"rate_limited","retry_after_s":N}`
and a `Retry-After` header. Replaying an accepted idempotency key does not use another
send token. If SQLite is unavailable, requests fail closed with `503`.

Request bodies are limited to 8 KiB, push tokens to 4 KiB, and sealed envelopes to 3,400
bytes. Idempotency rows expire after 24 hours. Send logs contain only the handle, time,
size, and status, and expire within the configured retention period (at most seven days).

## Relay settings

| Environment variable | Meaning |
| --- | --- |
| `AIUR_RELAY_APP_TOPICS` | Required comma-separated allowed app IDs |
| `AIUR_RELAY_FALLBACK_<APP_TOPIC_SLUG>` | Required pinned fallback JSON for each app ID |
| `AIUR_RELAY_DATABASE` | SQLite database path; defaults to `relay.sqlite3` |
| `AIUR_RELAY_PORT` | HTTP port; defaults to `4001` |

Fallback values use `{"title":"Aiur","body":"Open Aiur"}` and the combined title and
body must fit within 200 UTF-8 bytes. The relay rejects registrations for app IDs without
a configured fallback.

## Monitor the daemon from the host

Run the host monitor under the daemon's OS account with Node.js 22.16 or later.
Copy `scripts/host-alerts/host-alerts.mts` from your Aiur checkout to a
stable host path.

Find the target instance's heartbeat under its state root at
`<instance>/<project>/executor/<repo>.daemon-heartbeat`. By default the root
is `.aiur-state` in the daemon's working directory. Detached runs may have a
separate state root. The daemon log names the exact path in
`daemon_heartbeat write path=…` when debug logging is enabled.

Configure a push adapter that runs independently of Aiur. It reads a JSON
record on standard input and returns zero when the push service accepts it.
Use the record's `id` as the push service's idempotency key. Keep credentials
in the adapter's environment or a protected file.

Create `~/.config/systemd/user/aiur-dead-man.service` with absolute paths for
your installation:

```ini
[Unit]
Description=Check Aiur daemon heartbeat

[Service]
Type=oneshot
ExecStart=/usr/bin/node --experimental-strip-types /opt/aiur/host-alerts.mts check --heartbeat /path/to/repo.daemon-heartbeat --push-command /path/to/aiur-push-adapter
```

Create `~/.config/systemd/user/aiur-dead-man.timer`:

```ini
[Unit]
Description=Watch Aiur daemon heartbeat

[Timer]
OnBootSec=1min
OnUnitInactiveSec=1min
AccuracySec=1s

[Install]
WantedBy=timers.target
```

Run `systemctl --user daemon-reload` and
`systemctl --user enable --now aiur-dead-man.timer` on the host. Use a
persistent user service manager or equivalent system service so the timer
keeps running after logout.

Give each monitored instance its own timer and
service. The check fires on the first tick after the heartbeat is missing
or ten minutes old. A newer heartbeat re-arms it. Disable the timer before
planned downtime if you want to suppress the outage notification.

The check writes the outage record next to the heartbeat before contacting
the push service. A failed push retries on the next tick with the same
record and ID. When Aiur starts, it imports the record to the Executor wake
inbox. The process-death watchdog still records crash evidence separately.

### Submit host-job alerts

Host jobs can submit to the same inbox even while Aiur is stopped:

```sh
node --experimental-strip-types /opt/aiur/host-alerts.mts submit \
  --heartbeat /path/to/repo.daemon-heartbeat \
  --source backup --id job-2026-11-29 --message "Backup failed"
```

The tool atomically writes a JSON record with four string fields:

| Field | Meaning |
| --- | --- |
| `source` | Stable job or service name, up to 80 characters |
| `id` | Stable occurrence identifier, up to 128 characters |
| `message` | Alert text, up to 2,048 UTF-8 bytes |
| `observed_at` | UTC timestamp in ISO 8601 format |

Source and ID accept ASCII letters, digits, dots, underscores, and hyphens.
The filename is the lowercase SHA-256 of the compact JSON array
`[source,id]` plus `.json`. Keep the first record for each pair, reuse the
ID on retries, and use a new ID for a separate occurrence.

Records go in
`<heartbeat>.alerts/`. Aiur checks that directory at startup and every ten
seconds and moves recorded alerts into `delivered/` after the wake is durable.
Keep the delivered files for as long as the producer may retry their IDs.

Read the records with `aiur executor-wait`, which reports
`system.host.alert` wakes with their source, ID, and message.
Restrict write access to trusted host jobs.
