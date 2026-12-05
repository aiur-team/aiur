#!/usr/bin/env bash
# @cli-reference aiur restart --keep-agents --allow-plain-fallback|Lets a keep-agents restart fall back to a plain restart (agents killed) when the handoff preflight fails after its retries. Without it the restart refuses and leaves the daemon running.|aiur restart --keep-agents --allow-plain-fallback
# @cli-reference aiur executor-attach --check [--json]|Diagnose Executor attachment without changing it; exit 1 for fail or unknown.|aiur executor-attach --check --json
# @cli-reference aiur executor-attach --harness claude|Required: explicitly select claude or codex.|aiur executor-attach --harness claude
# @cli-reference aiur executor-attach --harness claude --print-config|Prints hooks instead of installing them; Codex always prints.|aiur executor-attach --harness claude --print-config
# @cli-reference aiur executor-attach --harness claude --takeover|Replaces a live binding; off by default.|aiur executor-attach --harness claude --takeover
#
# Shared aiur launcher engine.
#
# Owns every aiur subcommand. Both the installed `aiur` (bin/aiur.js) and the dev
# `aiurdev` (scripts/aiurdev) exec this one engine, differing only in which
# release is run:
#
#   AIUR_RELEASE_DIR    release dir whose bin/aiur is exec'd (required; set by the caller)
#
# There is a single `aiur` distribution identity (node/cookie/session). aiurdev
# shares it. The identity vars resolve to the fixed `aiur` values; they remain
# overridable only so tests can redirect state to a temp dir:
#
#   AIUR_BG_STATE_DIR   cookie + state dir  (default: ~/.config/aiur)
#   AIUR_COOKIE_FILE    cookie file         (default: $AIUR_BG_STATE_DIR/cookie)
#   AIUR_SESSION_PREFIX tmux session prefix (default: aiur)
#   AIUR_PROFILES_FILE  profiles file       (default: ~/.config/aiur/aiur.profiles)
#   AIUR_RELEASE_NODE   full node name      (default: aiur-$USER@127.0.0.1)
#
set -euo pipefail
# Raise the soft open-file limit toward the hard maximum. High agent concurrency
# spawns many tmux/opencode/git subprocesses + sockets; on hosts with a low
# default (macOS ships 256) that exhausts file descriptors (:emfile) and crashes
# the node. Soft<=hard needs no privilege; best-effort, never fatal.
__aiur_hard_nofile="$(ulimit -Hn 2>/dev/null || echo)"
if [ "${__aiur_hard_nofile}" = "unlimited" ]; then
  ulimit -Sn 65536 2>/dev/null || true
elif [ -n "${__aiur_hard_nofile}" ]; then
  ulimit -Sn "${__aiur_hard_nofile}" 2>/dev/null || true
fi
unset __aiur_hard_nofile
# Export the effective soft limit after the best-effort raise. The BEAM uses
# this inherited value for FD-headroom admission on hosts without procfs,
# avoiding a runtime `ulimit` subprocess precisely when descriptors are scarce.
__aiur_soft_nofile="$(ulimit -Sn 2>/dev/null || echo)"
if [[ "$__aiur_soft_nofile" =~ ^[0-9]+$ ]]; then
  export AIUR_NOFILE_SOFT_LIMIT="$__aiur_soft_nofile"
else
  unset AIUR_NOFILE_SOFT_LIMIT
fi
unset __aiur_soft_nofile
# Preserve the shell that initiated the run as a best-effort Executor root.
# An explicit positive override wins (service managers may know a better root);
# otherwise the engine's parent is the nearest identity available before tmux
# hands daemon ownership to its pane launcher.
if ! [[ "${AIUR_OPERATOR_PID:-}" =~ ^[1-9][0-9]*$ ]]; then
  if [[ "${PPID:-}" =~ ^[1-9][0-9]*$ ]]; then
    export AIUR_OPERATOR_PID="$PPID"
  else
    unset AIUR_OPERATOR_PID
  fi
fi
die() {
  echo "❌ $*" >&2
  exit 1
}
engine_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
engine_source="${BASH_SOURCE[0]}"
# Missing siblings fail here by path, not later as "command not found".
AIUR_ENGINE_MODULES="identity oneshot webhook_doctor dotenv run crash-evidence container processes reap instance session remote remote_request_id remote_all project fleet_pause gateway gateway_enroll node_name control control_reply_bounds workflows commands command_request question_answers executor_commands executor_thread notify report_commands test-private-state lifecycle restart restart_build restart_rollback release_keeper handoff upgrade pre_pr history ticket usage capacity voice"
for __aiur_engine_module in $AIUR_ENGINE_MODULES; do
  [ -f "$engine_dir/engine/$__aiur_engine_module.sh" ] ||
    die "missing engine module: $engine_dir/engine/$__aiur_engine_module.sh"
  source "$engine_dir/engine/$__aiur_engine_module.sh"
done
unset __aiur_engine_module
usage() {
  cat <<'EOF'
Usage: aiur [--interactive] [--no-dashboard] [--executor] [--pause] [--max-agents <n>] [--logs-root <path>] [--port <port>] [--host <host>] [config-path]
       aiur --instance <name|all> <command>  run a supported control command against one or every remote instance
       aiur --gateway <name|label|id|all|local> <command>  like --instance, matching a registry name, label or gateway id
       aiur run [--bg] [--container] [--no-dashboard] [--executor] [--debug]  explicit launch form
       aiur init [--force]   scaffold .aiur/config (interactive setup wizard)
       aiur skills install  link skills for Claude and Codex
       aiur token create <name> [--scope read|write] | list | revoke <name>  manage machine credentials
       aiur usage [<provider>] [--json]  show usage (or use 'usage codex --refresh')
       aiur capacity report --since <date> [--json]  capacity policy metrics since a date
       aiur login <harness> <name> [--dir <path>]  sign in to a supported backend account
       aiur accounts [<harness>] [--json]  list registered accounts
       aiur logout <harness> <name> [--purge]  remove a backend account
       aiur --bg [--no-dashboard] [--executor] [--debug]   start detached; dashboard on unless suppressed
       aiur ci-report FILE   submit local CI retry or flake repair evidence
       aiur stop             stop the running session
       aiur restart [--keep-agents [--allow-plain-fallback]] [--no-build] [run flags]  prepare the build, stop, start again (detached)
       aiur status [--handoff [--json]]  show agent status or last handoff
       aiur agents [--json]   show each agent's state + current activity
       aiur command [cancel <pending-id> | <decision-id> [--option id|--custom-response text [--relayed --quote words]]]  list, show, answer, or cancel a pending Command
       aiur command request <question> [--option id=label]… [--media file|https-url[,kind=,alt=,caption=,option=]]… [--recommend id] [--blocking] [--urgency low|normal|high|critical] [--ticket n] [--context-file path] [--short-summary text] [--after ticket[,ticket…]] [--executor-id id] [--idempotency-key key] [--json]
       aiur commands [repair | <decision-id>] [--filter all|open|blocking|resolved|needs-you|with-executor|from-executor] [--blocking] [--ticket <id>] [--search <text>] [--cursor <cursor>] [--limit <n>] [--json]
       aiur operator-relay-answer <decision-id> --expected-version <n> (--option <id>|--custom-response <text>) --quote <words> --relayed-by <id> --idempotency-key <key> [--supersede]
       aiur executor-ack <decision-id> [--executor-id <id>]
       aiur executor-claim-decision|executor-release-decision <decision-id> --as <executor> [--ttl <seconds>]
       aiur executor-answer <decision-id> --expected-version <n> (--option <id>|--custom-response <text>) --rationale <text> --idempotency-key <key> [--supersede] [--executor-id <id>]
       aiur answer <decision-id> (--option <id>|--custom-response <text>) --operator
       aiur executor-escalate <decision-id> --expected-version <n> --reason <text> [--executor-id <id>]
       aiur executor-reclassify <decision-id> --expected-version <n> --rationale <text> [--executor-id <id>]
       aiur executor-moot <decision-id> --expected-version <n> --reason-class <class> [--reason <text>] [--executor-id <id>]
       aiur units [--scope live|unfinished|all|none] [--condition active|alert|paused|queued|finished]... [--format auto|table|records] [--json]
       aiur queue show [--queue NAME] [--json]  read queue; queue add also accepts --json for per-ticket outcomes
       aiur queue add <ids…> [--json]           add tickets; other mutations steer the queue
       aiur build-orders [<root>] [--json] [--contract build-order.v1]  show the Build Order catalog or one root
       aiur history export|label-writes ...  local history export or optional paced classification labels
       aiur ticket estimate <id> [<hours> | --clear] [--reason <text>] [--by <who>] [--json] | reopen <id> --reason <text> [--state todo|rework] [--json]
       aiur ticket owner <id> [--json]  show ownership; find|create|update <request.json|-> reviews ticket intake
       aiur ownership migrate --map <prefix>=<gateway> [--map ...] [--apply] [--json]  claim tickets from state labels
       aiur ticket assign <id> --to <gateway> --reason <text> [--force] [--as <id>] [--json]  transfer ownership
       aiur blocker confirm|dismiss <ticket> <blocker>  hold a ticket on a worker-declared blocker, or keep it advisory
       aiur lane set <lane> <ids...> [--as <who>] [--source cli|backfill-agent] [--json]
       aiur lane clear <ids...> [--as <who>] [--json]
       aiur lane confirm <ids...> [--lane <key>] [--as <who>] [--json]
       aiur lane show [<ids...>] [--unconfirmed] [--json]
       aiur lane list [--json]
       aiur epic set|clear|confirm ...  deprecated alias for aiur lane
       aiur epic create <slug> --label <text> [--icon <heroicon>] [--hue <0-359>] [--root <n>] [--as <who>] [--json]
       aiur epic edit <slug> [--label <text>] [--icon <heroicon>] [--hue <0-359>] [--as <who>] [--json]
       aiur epic add <slug> <feature...> [--as <who>] [--json]
       aiur epic remove <slug> <feature...> [--as <who>] [--json]
       aiur epic show [<slug>] [--json]
       aiur epic list [--json]
       aiur feature create <slug> --label <text> [--hue <0-359>] [--lane <key>=<label> --lane-icon <key>=<heroicon>]... [--epic-hue <key>=<gruvbox-name or 0-359>]... [--in <epic>] [--as <who>] [--json]
       aiur feature add <slug> <ids...> [--lane <key>] [--epic-hue <key>=<gruvbox-name or 0-359>] [--move] [--source backfill-agent] [--as <who>] [--json]
       aiur feature remove <slug> <ids...> [--as <who>] [--json]
       aiur feature also <slug> <ids...> [--remove] [--as <who>] [--json]
       aiur feature baseline <slug> [--replace] [--as <who>] [--json]
       aiur feature edit <slug> [--label <text>] [--hue <0-359>] [--end now|<ISO-8601>] [--add-lane <key>=<label>]... [--epic-hue <key>=<gruvbox-name or 0-359>]... [--lane-icon <key>=<heroicon>]... [--as <who>] [--json]
       aiur feature confirm <slug> <ids...> [--as <who>] [--json]
       aiur feature show [<slug>] [--unconfirmed] [--json]
       aiur gateway permissions [<peer>] [--json] | grant <peer> <categories> | revoke <peer> [<categories>] | trust <peer> --full | reload  local only
       aiur gateway discover | list | status <gateway> | migrate-state | prove <ownership|gateways|mvp>  discover gateways, migrate state, or record runbook evidence
       aiur voice transcripts [<conversation_id>] [--target <ticket>|executor] [--limit N] [--json]
       aiur analytics [--range run|full] [--since <ISO-8601>] [--until <ISO-8601>] [--build-order <id>] [--json]
       aiur github-cost [--budget graphql|core|all] [--format auto|table|records] [--json]  deprecated; rank GitHub API spend by call site
       aiur workflows list | start <type> <ticket-id> | show <ticket-id>
       aiur experiments list [--status <status>] [--kind before_after|ab] [--json]
       aiur experiments abandon <id> --reason <text> --confirm [--json]
       aiur experiments show <id> [--json] | freeze <id> [--window before|after|observation] [--reason <text>] [--json]
       aiur experiments amend <id> --change-at <timestamp> [--json]
       aiur experiments import-baseline <id> --source <file> --sha256 <hex> --metric <pack/metric> [--summary-path <a.b.c>] [--json]
       aiur experiments events <id> [--json] [--refresh]
       aiur experiments create --from <file|-> | --title <title> --line <type>:<ref>[@time] --metric <pack>/<metric>[:direction] [--draft] [--no-freeze] [--json]
       aiur capabilities [--json]  read-only instance capability report
       aiur github-usage [--json]  deprecated GitHub usage alias
       aiur ticket-usage <ticket> [--json]  deprecated ticket usage alias
       aiur alerts [--needs-attention] [--limit <n> | --all] | ack ticket.<id>.agent.attention.duplicate-dispatch --executor-id <id>  show or acknowledge duplicate-dispatch alerts
       aiur executor-sweep [--json] [--apply]  inspect local Executor findings
       aiur watch [--full|--changes] [--interval <secs>]  server-side status board
       aiur listen [--topic <pattern> | --ticket <id>]  stream events as JSON lines
       aiur executor-listen [--topic <pattern>]  deprecated alias for listen
       aiur executor-wait [--timeout <seconds>] [--session-id <uuid> [--harness codex]] [--json]  block until Executor work arrives
       aiur executor-fast-forward <wake-id> [--as <id>]  acknowledge an externally covered wake prefix
       aiur executor-emit <topic> --payload <json>  publish an Executor event
       aiur executor say <text> [--attach <file>]  add an Executor reply to the thread
       aiur notify <review_ready|live|stalled|info> <text> [--ticket <N>] [--url <URL>]  notify the operator's devices
       aiur executor-subscribe|executor-unsubscribe <pattern>
       aiur executor-subscriptions  list persistent Executor bindings
       aiur workspace-recover <ticket-identifier> <generation>  release a held workspace after verified provider exit
       aiur executor-roster [--json]  list Executor consumers
       aiur executor-session [--json]  show Executor binding, hook age and harness handle
       aiur executor-attach --harness claude|codex [--takeover] [--print-config]
       aiur executor-attach --check [--json]
       aiur executor-detach  detach the Executor and revoke its hook token
       aiur executor-claim [--as <id>]  claim the wake stream, or refuse and name the live owner
       aiur executor-release [--as <id>]  give up this consumer's claim
       aiur executor-revoke <consumer-id>  operator-only revoke of a live owner's claim
       aiur set <key> <json> | --list [--json] | --unset <key>   manage persistent runtime settings
       aiur set max-agents <n>   change the session concurrent-agent cap
       aiur config explain <key> [--project owner/repo] [--json]   show which layer sets a config value
       aiur upgrade [--force]   install the newer aiur-cli on your channel
       aiur pause | resume             flip the global pause switch (whole daemon)
       aiur pause <ids|--all> | resume <ids|--all> | park <ids> | park --clear <ids>  pause, resume, park or clear a park marker
       aiur redispatch <ids> [--backend <backend>]  restart a ticket on current routing or a selected backend
       aiur rework <id> --reason <text> [--key <key>]  send a ticket back to rework, keep its PR as is, give the worker a turn; --key runs it at most once
       aiur take <id> | release <id>  mark or release an Executor-owned ticket
       aiur listen-mode <id> [steer|sync|async|mute] [--expected-version N] [--json]
       aiur message <id> [--message-id ID] <text>  send Executor text to a running agent
       aiur message --status <request-id>          inspect a queued message
       aiur --todo <ids...> [--only]  queue tickets; optionally dequeue all other pending tickets
       aiur pr merge <N> --reviewed-sha <sha> [--dry-run] [--approve-body-file <file>] [--inherited <check>]
       aiur findings [--unfiled] [--slugs] [--scope aiur|repo]  inspect host-local findings
       aiur findings --record <json> --repo <owner/repo>  append one validated finding
       aiur findings --digest [--scope aiur|repo]  generate the promoted Markdown digest
       aiur ask <title> [--body <text>|--body-file <path>] [--urgency low|normal|high] [--blocking]
       aiur ask --done <id> [--note <text>]  create or resolve an operator request
       aiur asks [--open|--all] [--json]  inspect current-repository operator requests
       aiur doctor [--repair]         check distribution, mise shims and gateway reachability
       aiur cleanup-stale [--dry-run]  list/reap stale manual-smoke leftovers
       aiur pre-pr           snapshot the base and run cheap PR gates without merging it
       aiur --version
Bare aiur: start or attach to this directory's interactive session.
EOF
}

# --- dispatch ----------------------------------------------------------------
dispatch_run() {
  [ ! -f "$engine_dir/aiur-mise-doctor" ] || bash "$engine_dir/aiur-mise-doctor" --check || true
  local mode="foreground" arg
  local args=()

  reject_legacy_config "$@"

  for arg in "$@"; do
    if [ "$arg" = "--container" ]; then
      [ "$mode" != "background" ] || die "--container cannot be combined with --bg"
      mode="container"
    elif [ "$arg" = "--bg" ]; then
      [ "$mode" != "container" ] || die "--container cannot be combined with --bg"
      mode="background"
    else
      args+=("$arg")
    fi
  done
  # bash 3.2 (macOS default) errors on "${args[@]}" when args is empty under
  # `set -u` — happens for a bare `--bg` run. Guard the expansion.
  run_session "$mode" "${args[@]+"${args[@]}"}"
}
aiur_engine_main() {
  # Only leading flags select remote targets/request ids; inherited state is cleared. See remote_request_id.sh.
  aiur_parse_remote_flags "$@" || return $?
  aiur_project_args "$@" || return $? && set -- "${AIUR_ARGS[@]+"${AIUR_ARGS[@]}"}"
  local cmd="${1:-}"
  # Names the running subcommand in control-RPC diagnostics so a failure says
  # which command failed instead of a generic "control rpc" (#1684).
  AIUR_CONTROL_COMMAND="${cmd:-run}"
  if [ -n "${AIUR_REMOTE_INSTANCE:-}" ]; then
    validate_remote_instance_name || return $?
    ensure_gateway_grants_local "$@" || return $?
    [ "$AIUR_REMOTE_INSTANCE" != all ] || ensure_remote_all_read_command "$@" || return $?
    ensure_remote_command_allowed "$@" || return $?
  fi
  case "$cmd" in
    __identity)
      aiur_print_identity
      ;;
    help | -h | -help | --h | --help)
      usage
      ;;
    --version)
      run_version "$@"
      ;;
    --todo)
      run_todo "$@"
      ;;
    --only)
      echo "aiur: --only is valid only with --todo" >&2
      exit 64
      ;;
    init) run_init "$@" ;;
    skills) shift; "${AIUR_JS_RUNTIME:-node}" "$engine_dir/install-skills.cjs" "$@" ;;
    login)
      run_account_login "$@"
      ;;
    token)
      shift
      aiur_resolve_identity
      run_local_cli token "$@"
      ;;
    accounts) shift; usage_alias accounts "$@" ;;
    logout)
      run_local_cli "$@"
      ;;
    pr)
      export AIUR_PR_MERGE_ENGINE="$engine_source"
      run_local_cli "$@"
      ;;
    __pr-merge-state)
      run_control_rpc "Aiur.PrMerge.Record.print_watcher_state(\"$(encode_control_value "${2:-}")\" |> Base.decode64!())"
      ;;
    __pr-merge-record)
      run_control_rpc "Aiur.PrMerge.Record.publish(\"$(encode_control_value "${2:-}")\" |> Base.decode64!())"
      ;;
    ci-report) shift; run_ci_report "$@" ;;
    findings) run_findings "$@" ;;
    ask) run_ask "$@" ;;
    asks) run_asks "$@" ;;
    # @cli-reference aiur --categories a,b | Limits a new client token to the named control-call categories. | aiur token create hub --categories read,message
    # @cli-reference aiur --peer ID | Binds a new client token to a gateway id; categories default to `read`. | aiur token create hub --peer gw-hub
    # @cli-reference aiur --bg | Starts detached headless execution. Against an existing live session it exits successfully and names bare `aiur` as the attach command. A default headless session has no agent-list or chat panes; use the dashboard or control commands. | aiur --bg
    --bg)
      dispatch_run "$@"
      ;;
    run)
      shift
      dispatch_run "$@"
      ;;
    doctor) shift; run_doctor "$@" ;;
    status)
      shift
      cmd_status "$@"
      ;;
    usage)
      shift
      cmd_usage "$@"
      ;;
    capacity) shift; if [ "${1:-}" = report ]; then shift; cmd_capacity_report "$@"; else cmd_capacity "$@"; fi ;;
    agents) shift; cmd_agents "$@" ;;
    # @cli-reference aiur ledger | Reports open tickets beyond their state age limit from the daemon ticket snapshot. | aiur ledger
    ledger) shift; cmd_ledger "$@" ;;
    # @cli-reference aiur command | Lists open Commands; use the same command with an ID for detail or an answer. `commands` remains a compatibility alias. | aiur command
    # @cli-reference aiur command --filter open | Applies the existing Command filters through the canonical singular command. | aiur command --filter open
    # @cli-reference aiur command DECISION-ID | Shows question, options, recommendation, context, status and delivery; a multi-question Command adds every question and a fill-in answer template. | aiur command dec_123
    # @cli-reference aiur command DECISION-ID --option ID | Records a local operator answer after preview and exact-ID confirmation in an interactive terminal. | aiur command dec_123 --option keep
    # @cli-reference aiur command DECISION-ID --custom-response TEXT | Records a local operator's bounded text answer after interactive confirmation. | aiur command dec_123 --custom-response 'Wait for a fresh build'
    # @cli-reference aiur command DECISION-ID --option ID --relayed --quote TEXT [--idempotency-key KEY] | Relays an operator's already-given answer with the current version and a generated idempotency key unless one is supplied. Reuse a supplied key to safely retry after an unknown outcome; requires the relay config gate. | aiur command dec_123 --option keep --relayed --quote 'Keep them' --idempotency-key relay-1
    # @cli-reference aiur command request <question> --context-file PATH | Reads up to 20,000 characters of local Markdown context before RPC; omitted by default. | aiur command request 'Ship?' --context-file release.md
    # @cli-reference aiur command request <question> --recommend ID | Moves the named supplied option first; omitted by default. | aiur command request 'Ship?' --option yes=Ship --option no=Wait --recommend yes
    # @cli-reference aiur command request <question> --short-summary TEXT | Adds a concise Command title; omitted by default. | aiur command request 'Ship?' --short-summary 'Beta release'
    # @cli-reference aiur command request <question> | Creates an Executor-originated Command for the human; requires a running daemon. | aiur command request 'Ship today?' --option yes=Ship --option no=Wait
    command)
      shift
      cmd_command "$@"
      ;;
    commands)
      shift
      cmd_commands "$@"
      ;;
    # @cli-reference aiur operator-relay-answer ID --quote TEXT --relayed-by EXECUTOR | Both flags are required: preserve verbatim operator words and the recording Executor identity. Requires the relay config gate, version, choice and idempotency key. | aiur operator-relay-answer dec_123 --expected-version 1 --option keep --quote 'keep them' --relayed-by attended-executor --idempotency-key palette-1
    operator-relay-answer)
      shift
      cmd_operator_relay_answer "$@"
      ;;
    executor-ack | executor-claim-decision | executor-release-decision)
      if [ "$1" = executor-ack ]; then shift; cmd_executor_ack "$@"; else cmd_executor_claim_decision "$@"; fi
      ;;
    executor-answer)
      shift
      cmd_executor_answer "$@"
      ;;
    answer)
      shift
      cmd_operator_answer "$@"
      ;;
    executor-escalate)
      shift
      cmd_executor_escalate "$@"
      ;;
    executor-reclassify)
      shift
      cmd_executor_reclassify "$@"
      ;;
    executor-moot)
      shift
      cmd_executor_moot "$@"
      ;;
    units) shift; cmd_units "$@" ;;
    queue)
      shift
      cmd_queue "$@"
      ;;
    ticket) shift; cmd_ticket "$@" ;;
    blocker) shift; cmd_blocker "$@" ;;
    ownership) shift; cmd_ownership "$@" ;;
    lane) shift; cmd_lane "$@" ;;
    epic) shift; cmd_epic "$@" ;;
    feature) shift; cmd_feature "$@" ;;
    gateway) shift; cmd_gateway "$@" ;;
    build-orders)
      shift
      cmd_build_orders "$@"
      ;;
    history) shift; cmd_history "$@" ;;
    voice) shift; cmd_voice "$@" ;;
    analytics) shift; cmd_analytics "$@" ;;
    retention) shift; cmd_retention "$@" ;;
    github-cost) shift; usage_alias github-cost "$@" ;;
    workflows) shift; cmd_workflows "$@" ;;
    experiments) shift; cmd_experiments "$@" ;;
    capabilities) shift; cmd_capabilities "$@" ;;
    ticket-usage) shift; usage_alias ticket-usage "$@" ;;
    github-usage) shift; usage_alias github-usage "$@" ;;
    alerts)
      shift
      cmd_alerts "$@"
      ;;
    executor-sweep)
      shift
      cmd_executor_sweep "$@"
      ;;
    watch)
      shift
      cmd_watch "$@"
      ;;
    listen|executor-listen)
      shift
      cmd_listen "$@"
      ;;
    executor-wait)
      shift
      if [ -n "${AIUR_REMOTE_INSTANCE:-}" ]; then
        run_remote_all_executor_wait "$@"
        return $?
      fi
      cmd_executor_wait "$@"
      ;;
    executor) shift; cmd_executor_thread "$@" ;;
    notify) shift; cmd_notify "$@" ;;
    executor-emit)
      shift
      cmd_executor_emit "$@"
      ;;
    executor-subscribe | executor-unsubscribe)
      shift
      cmd_executor_subscription "$cmd" "$@"
      ;;
    executor-subscriptions)
      shift
      cmd_executor_subscriptions "$@"
      ;;
    executor-roster | executor-session | executor-attach | executor-detach)
      shift; "cmd_${cmd//-/_}" "$@" ;;
    executor-fast-forward)
      shift
      cmd_executor_fast_forward "$@"
      ;;
    executor-claim)
      shift
      cmd_executor_claim "$@"
      ;;
    executor-release)
      shift
      cmd_executor_release "$@"
      ;;
    executor-revoke)
      shift
      cmd_executor_revoke "$@"
      ;;
    set | config | upgrade | release-keeper) shift; "cmd_${cmd//-/_}" "$@" ;;
    pause | resume | park | take | release)
      shift
      case "$cmd" in
        take | release) cmd_executor_ownership "$cmd" "$@" ;;
        *) cmd_pause_resume "$cmd" "$@" ;;
      esac
      ;;
    redispatch) shift; cmd_redispatch "$@" ;;
    rework) shift; cmd_rework "$@" ;;
    reset-budget) shift; cmd_reset_budget "$@" ;;
    workspace-recover)
      shift
      cmd_workspace_recover "$@"
      ;;
    listen-mode)
      shift
      cmd_listen_mode "$@"
      ;;
    message)
      shift
      cmd_message "$@"
      ;;
    cleanup-stale)
      shift
      cmd_cleanup_stale "$@"
      ;;
    pre-pr)
      shift
      cmd_pre_pr "$@"
      ;;
    stop)
      cmd_stop
      ;;
    restart)
      shift
      cmd_restart "$@"
      ;;
    "")
      dispatch_run
      ;;
    -*)
      # leading-flag forms (e.g. `aiur --interactive <config>`) are a run
      dispatch_run "$@"
      ;;
    *)
      # a path/config argument is a run; anything else is a usage error
      if [ -e "$cmd" ]; then
        dispatch_run "$@"
      else
        echo "aiur: unknown command: $cmd" >&2
        warn_if_cli_behind_release_checkout
        usage >&2
        exit 64
      fi
      ;;
  esac
}
source "$(dirname "${BASH_SOURCE[0]}")/aiur-daemon-supervisor.sh"
source "$(dirname "${BASH_SOURCE[0]}")/aiur-queue.sh"
source "$(dirname "${BASH_SOURCE[0]}")/aiur-lane.sh"
source "$(dirname "${BASH_SOURCE[0]}")/aiur-epic.sh"
source "$(dirname "${BASH_SOURCE[0]}")/aiur-feature.sh"
source "$(dirname "${BASH_SOURCE[0]}")/aiur-gateway.sh"
source "$(dirname "${BASH_SOURCE[0]}")/aiur-capabilities.sh"
source "$(dirname "${BASH_SOURCE[0]}")/aiur-executor-session.sh"
source "$(dirname "${BASH_SOURCE[0]}")/aiur-experiments.sh"
if [ "${BASH_SOURCE[0]}" = "${0}" ]; then
  aiur_engine_main "$@"
fi
