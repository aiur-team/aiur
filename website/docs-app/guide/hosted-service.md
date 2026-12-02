# Hosted service container

`packaging/docker/Dockerfile.daemon` builds a daemon image for container
platforms. It holds the production release, `git`, `gh`, Claude Code and Codex,
runs as the unprivileged `aiur` user, and starts the daemon in the foreground
on `$PORT` (default `4000`).

Its Docker `HEALTHCHECK` probes `/healthz`. CI publishes it as
`ghcr.io/aiur-team/aiur/daemon`; the `ghcr.io/aiur-team/aiur` image stays the
development toolchain image.

## State volume

Mount one volume at `/data`. The image sets `HOME=/data` and
`AIUR_BG_STATE_DIR=/data/engine`, so `~/.aiur` (instance state, GitHub budget
ledger, logs), the Erlang cookie and agent CLI logins survive restarts. Supply
config at `AIUR_CONFIG_FILE` (default `/data/config`) and set
`workspace.root: /data/workspaces` to keep workspaces.

Set `AIUR_ERLANG_COOKIE`, or place a cookie at `AIUR_COOKIE_FILE`
(`/data/engine/cookie`). Supply dashboard, tracker and provider credentials
through the platform's secret store.

## Railway

The repository root `railway.json` builds this image, probes `/readyz`,
restarts on failure and requires a volume at `/data`. See
[Railway deployments](./railway.md) for operator and consumer credentials.

A Railway volume attaches to one service and blocks replicas. Run more
instances as more services, each with its own volume.
