# Deploy Aiur on Railway

This guide deploys the Aiur daemon image as a Railway service. Railway is one
hosted platform option; the same image can run on other container platforms.
The repository's [`railway.json`](https://github.com/aiur-team/aiur/blob/main/railway.json)
is the deploy template.

## 1. Deploy the daemon service

Create one Railway service from the Aiur repository using its template. It
builds `packaging/docker/Dockerfile.daemon`, starts the release in the
foreground and listens on Railway's `$PORT` (default `4000`).

Configure one persistent volume mounted at `/data`; the image stores instance
state, logs, the GitHub budget ledger, the Erlang cookie and CLI login state
there. The service health check is `/readyz`.

Keep the service's configuration at `/data/config` (the default
`AIUR_CONFIG_FILE`) and set `workspace.root: /data/workspaces`.

Railway attaches a volume to one service. Do not enable replicas for a service
with this volume; add separate services with separate volumes when scaling out.

## 2. Add platform variables and GitHub access

Put credentials in Railway's service variables, marking secret values private.
Set `AIUR_SECRETS_FROM_ENV=1` so the daemon reads platform variables and skips
dotenv files. Startup preflight names missing variables without printing their
values.

Persist `/data` across deployments and set `AIUR_STATE_PERSISTENT=1`. Otherwise,
configure `AIUR_SECRET_KEY_BASE` with at least 64 bytes.

Set `AIUR_ERLANG_COOKIE` to a random value of at least 16 letters, digits,
`_` or `-`, or use a mounted `AIUR_COOKIE_FILE`.

For GitHub, use a GitHub App. Create and install it on the target repository.
Set `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID` and
`GITHUB_APP_PRIVATE_KEY` as Railway variables.

Grant **Contents**, **Issues** and **Pull requests** read/write, **Checks**
read, and **Actions** read. Grant **Actions** write only if using canary or
automatic failed-job reruns. Do not grant Administration, Secrets or Workflows.

GitHub adds Metadata read-only automatically. See [GitHub App
setup](/apis/github-auth#github-app-authentication) for the full permission and
webhook event list. Hosted mode rejects a PAT unless
`AIUR_GITHUB_ALLOW_PAT=1` explicitly opts into it; the App is preferred when
both are present.

Set `AIUR_GITHUB_WEBHOOK_SECRET` when configuring the optional GitHub webhook in
step 6. Add provider API keys required by your configured agent routes in the
same Railway variables panel; see step 4 for the operator and consumer rules.

## 3. Configure dashboard sign-in

Set the public dashboard URL in `server.public_url` using its HTTPS domain. Add
that exact domain to the Google OAuth Web application client's authorized
redirect URI as `https://<your-domain>/auth/google/callback`.

Set `AIUR_GOOGLE_CLIENT_ID` and `AIUR_GOOGLE_CLIENT_SECRET` as platform
variables. Allow only operator accounts in
`dashboard_auth.google.allowed_emails`, and enable passkeys:

```yaml
server:
  public_url: https://dashboard.example.com
  trusted_proxies: ["<railway-proxy-cidr>"]
dashboard_auth:
  google:
    allowed_emails: [operator@example.com]
  passkeys: true
  browser_basic_auth: false
```

Replace the proxy CIDR with the actual address range of the trusted proxy in
front of the service. Never trust a range reachable by untrusted workloads.

Configure both `AIUR_DASHBOARD_USERNAME` and `AIUR_DASHBOARD_PASSWORD` as
machine credentials. Google and passkey browser sessions also require them.

Sign in with an allowlisted Google account and enroll a passkey before relying
on passkey sign-in. See the [GUI authentication
guide](/guide/gui#authentication-and-network-exposure) for OAuth consent setup
and session details.

Use individually revocable bearer tokens for machine clients. Create them with
`aiur token create` in a trusted service shell and deliver them securely to
clients; browser access continues to use Google or passkey sessions.

## 4. Choose one model credential mode

Set `instance.mode: hosted` and choose exactly one deployment kind. Do not mix
operator subscription credentials and consumer API keys in a single deployment.

An **operator** instance runs work under the operator's own subscription:

```yaml
instance:
  mode: hosted
  deployment_kind: operator
```

Set `CLAUDE_CODE_OAUTH_TOKEN` for Claude subscription access. For Codex
subscription access, use the persistent volume and log in headlessly from a
Railway shell with
`CODEX_HOME="$AIUR_BG_STATE_DIR/codex" codex login --device-auth`.

The daemon image sets `AIUR_BG_STATE_DIR=/data/engine`. Complete the device
flow on a separate browser. These credentials remain in the state volume
across restarts.

A **consumer** instance serves user jobs and accepts API keys only:

```yaml
instance:
  mode: hosted
  deployment_kind: consumer
```

Set the provider API keys required by the configured routes, such as
`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`. Do not set
`CLAUDE_CODE_OAUTH_TOKEN` or store a Codex subscription login for a consumer.

Hosted checks reject the Claude subscription variable, and consumer account
profiles must follow the backend's API-key-only policy. See [hosted credential
modes](/guide/railway) for credential failure behavior.

## 5. Size the service and agent cap

Aiur reads Linux cgroup v2 limits. With finite CPU and memory limits and no
explicit agent cap, the default cap is the lower of its CPU estimate and the
memory estimate of 4 GiB peak RSS per agent:

```text
min(CPU rule, max(1, floor(memory.max / 4 GiB)))
CPU rule = max(2, schedulers + floor(schedulers / 4))
```

Set `agent.max_concurrent_agents` to a conservative value for the Railway
service's CPU and memory allocation; an explicit value overrides the derived
cap. Linux CPU pressure (PSI) holds new dispatch above
`agent.max_cpu_pressure` (20% by default). The container memory gate also
limits starts when memory use approaches its configured threshold.

See [container sizing and load
gates](/guide/dashboard-and-telemetry#sizing-a-container) and [agent resource
settings](/reference/configuration-agent#resource-based-dispatch-ceiling).
The 4 GiB figure is an initial estimate; measure representative workloads
before raising the cap.

## 6. Deliver GitHub webhooks

Register a GitHub App webhook at
`https://<your-domain>/api/v1/github/webhook` and use the same secret as
`AIUR_GITHUB_WEBHOOK_SECRET`. The webhook and dashboard share the daemon
origin.

At the public proxy, route only `/api/v1/github/webhook` to the webhook ingress
and keep other paths behind dashboard sign-in. The receiver verifies GitHub's
HMAC signature. Polling remains a complete fallback if you do not configure a
webhook. See [webhook setup and delivery
states](/apis/github-webhooks#optional-webhook).

## 7. Run several instances for one repository

Use separate Railway services, each with its own persistent volume and stable
`instance.id`. Configure the same TLS PostgreSQL URL in
`AIUR_LEASE_DATABASE_URL` on every participating service.

The shared store coordinates ticket-run leases, repository leader election
and instance heartbeats. Primary instances are eligible to hold the repository
leader lease; only its current holder runs repository-wide landing,
quarantine, merge-queue and main-branch work.

GitHub budget metering coordinates API admission among daemons on the same
machine that use the same credential. Separate Railway services do not share a
host-wide broker. See the [GitHub budget guide](/apis/github-budgets) before
sizing shared credentials.

The dashboard and status roster report live instances when the shared store is
available. Use `instance.role: secondary` for services that should never lead.
Use `instance.owns` / `instance.pool` when assigning ticket ownership.

The [multi-instance guide](/guide/quick-start#running-two-daemons-against-one-repository)
covers the configuration and failure behavior. Scale out by adding services,
not replicas: each service needs its own volume.

## 8. Keep the network boundary narrow

Use one Railway region for services sharing a coordination database. Keep
consumer backends on Railway's private network.

Expose the dashboard through HTTPS and route only the webhook path through
public ingress. The dashboard remains behind Google/passkey sign-in.

Agent sandboxes run outside the private backend network. Do not put private
service credentials or unrestricted backend access in their network path.

Erlang distribution remains loopback-only on every instance. Remote Control
uses HTTPS; opening distribution ports between services is not required.

You can register remote daemons and target one with `aiur --instance <name>`;
see [remote instances](/reference/cli-options#remote-instances). The fleet
Executor controls planned in #5974 are future work and are not needed here.

The related planning tickets are #5939, #5940, #5941, #5943, #5942 and #5947.
This page uses only settings present on `main`.
