defmodule Aiur.CodingAgent.Backend do
  @moduledoc """
  The behaviour every coding-agent backend adapter implements.

  A backend is exactly two things:

    1. one adapter module implementing these callbacks, and
    2. one entry in `Aiur.CodingAgent.backends/0` — the registry, the
       single source of backend identity.

  Adding a backend must require nothing else: no new `case` clause in
  dispatch code, no edits outside the new module and its registry
  entry. Cross-backend variance is either a callback here or a
  declared capability in the registry entry (`t:capabilities/0`).
  Unknown backends fail loud in the registry accessors, never here.

  See `CONTRIBUTING.md` § Adding a harness adapter for the contributor checklist.

  ## Session contract

  A session is the adapter-owned map returned by `c:start_session/2`
  and threaded through every later callback. `Aiur.AgentRunner`
  additionally tags it with `:backend` (the resolved registry key)
  after start, and reads these adapter-set keys:

    * `:thread_id` — the backend-native session/thread id when known
      (`nil` until the first turn for adapters that learn it late).
    * `:resumed` — `true` only when `c:start_session/2` successfully
      rejoined the thread named by `opts[:resume_thread_id]`.

  ## Resume contract

  Resume is carried by `c:start_session/2`, not a separate callback:
  a backend whose registry entry declares `resumable: true` receives
  `opts[:resume_thread_id]` and must attempt to rejoin that thread,
  setting `resumed: true` on success. Each adapter owns its fallback policy:
  Codex retains its legacy clean-start fallback after any resume failure;
  Muse starts cleanly only for a confirmed missing session and returns
  authentication, transport, and other uncertain errors. Non-resumable
  backends never receive the option.

  ## Interrupt policy

  In-turn interruption is in-band: the runner sends
  `{:pause_agent, request_id}` and
  `{:agent_queue_updated, identifier, item_id, deliver_now?}` to the
  process executing `c:run_turn/4`. The registry flags
  `can_interrupt` / `safe_checkpoints` / `immediate_delivery` declare
  how the runner schedules delivery around those messages. The
  optional `c:interrupt/1` callback is the out-of-band variant for
  backends whose live process is cut externally (the persistent REPL:
  Ctrl+C into the pane).
  Optional `c:steer/3` delivers mid-turn input without cancelling the turn.
  """

  alias Aiur.CodingAgent

  @typedoc "The adapter-owned session map. See \"Session contract\"."
  @type session :: map()

  @typedoc "Injected terminal I/O accepted by a provider-specific setup callback."
  @type init_io :: %{
          puts: (IO.chardata() -> :ok),
          input: (String.t(), String.t() | nil, String.t() | nil -> String.t() | nil),
          select: (String.t(), [String.t()], String.t() -> String.t()),
          multiselect: (String.t(), [String.t()], [String.t()] -> [String.t()]),
          confirm: (String.t(), boolean() -> boolean())
        }

  @typedoc "Usage family identity consumed by accounting without exposing its adapter modules."
  @type usage_contract :: %{
          required(:provider) => atom(),
          optional(:backend) => atom(),
          optional(:transport) => atom()
        }

  @typedoc """
  One registry entry in `Aiur.CodingAgent.backends/0`. Required keys
  exist on every backend; optional keys are declared capabilities:

    * `:delivery` — non-derivable transport, mid-turn injection, pull-tool,
      hook-boundary and native-question facts for `Aiur.Harness.Capabilities`.
      Omitted declarations get conservative defaults.
    * `:hosted_execution` — declared permission, network, and credential
      boundaries consumed by hosted-mode validation. Omitted facts are unsafe.
    * `:launch_telemetry` — module exporting `prepare_launch/2` and `revoke/1`
      for backend-correlated launch capabilities (distinct from `:run_telemetry` decoding).
    * `:children` — child specs the harness needs before the Orchestrator
      starts, collected once by `Aiur.CodingAgent.child_specs/0` in `:init_order`.
    * `:display_tailer` — module exporting `start/1`, `current_session/1`,
      `buffer_operator_delivery/3`, `handoff_state/1` and `restore_handoff/2`.
      Required when `:rc_display_tail` is true.
    * `:native_transcript` — module exporting `read/2` for bounded read-only
      native session context; absence reports unavailable.
    * `:immediate_delivery` — Executor messages pass straight through
      to the live process instead of holding at a checkpoint.
    * `:remote_transport` — the backend an RC-promoted session
      actually runs on (remote control physically runs on the
      persistent-REPL transport).
    * `:fallback_backend` — the backend a failed spawn degrades to,
      once, so a transport failure never strands an issue.
    * `:remote_worker` — whether sessions and workspace tools can execute on
      configured SSH workers. Defaults to `true`; direct local transports must
      opt out so dispatch never hands them a remote-only workspace path.
    * `:model_aliases` — whether generic model tags are `:native` (the
      backend's own CLI resolves `opus` to the newest opus, so aiur
      passes them through) or `:derived` (aiur synthesizes a family
      alias per `Aiur.CodingAgent.Models` and resolves it to the newest
      version itself). Defaults to `:native`.
    * `:recoverable_session_error` — provider-owned predicate for errors
      that can safely restore claimed work and replace the stale session.
    * `:usage` — provider family and optional accounting backend/transport;
      accounting owns the mapping from this family to its usage adapters.
    * Provider adapters may expose `restore_handoff_session/3`,
      `handoff_socket_name/1`, `restore_handoff_transport/3`,
      `adopt_handoff_turn/4`, and `compact_session/3` for provider-owned
      daemon handoff and compaction behavior. An adapter for a backend whose
      registry entry declares `handoff: :in_daemon` additionally exposes
      `handoff_state/2`, `adopt_handoff_session/2` and `resume_handoff_turn/2`.
  """
  @type capabilities :: %{
          required(:adapter) => module(),
          required(:transcript) => module(),
          required(:family) => String.t(),
          required(:can_interrupt) => boolean(),
          required(:safe_checkpoints) => [atom()],
          optional(:control_application_confirmation) => :confirmed | :request_only | :unsupported,
          required(:remote_control) => boolean(),
          required(:resumable) => boolean(),
          optional(:remote_worker) => boolean(),
          required(:models) => [String.t()],
          optional(:model_aliases) => :native | :derived,
          required(:efforts) => [String.t()],
          optional(:delivery) => map(),
          optional(:hosted_execution) => Aiur.Harness.Capabilities.hosted_security(),
          optional(:immediate_delivery) => boolean(),
          optional(:handoff) => :relay | :repl | :in_daemon,
          optional(:remote_transport) => CodingAgent.backend(),
          optional(:fallback_backend) => CodingAgent.backend(),
          optional(:model_catalog) => (map() -> term()),
          optional(:model_probe) => (String.t(), keyword() -> {:ok, map()} | {:error, term()}),
          optional(:model_catalog_backend) => CodingAgent.backend(),
          optional(:meter_probe) => (atom(), CodingAgent.backend(), keyword() -> map()),
          optional(:recoverable_session_error) => (term() -> boolean()),
          optional(:launch_telemetry) => module(),
          optional(:display_tailer) => module(),
          optional(:native_transcript) => module(),
          optional(:run_telemetry) => (map() -> term()),
          optional(:presentation) => map(),
          optional(:pricing) => map(),
          optional(:usage) => usage_contract(),
          optional(:meter_identity_policy) => :account | :host_unverified,
          optional(:account_generation) => map(),
          optional(:accounts) => %{optional(atom()) => term()},
          optional(:default) => boolean(),
          optional(:rate_limit_fallback) => CodingAgent.backend(),
          optional(:configurable) => boolean(),
          optional(:init) => module(),
          optional(:init_order) => non_neg_integer(),
          optional(:children) => [Supervisor.child_spec() | module() | {module(), term()}],
          optional(:default_command) => String.t(),
          optional(:install_hint) => String.t(),
          optional(:minimum_version) => String.t(),
          optional(atom()) => term()
        }

  @doc "Start a session in the workspace. See \"Resume contract\"."
  @callback start_session(Path.t(), keyword()) :: {:ok, session()} | {:error, term()}

  @doc """
  Run one prompt turn. `{:paused, map()}` covers quota exhaustion and
  Executor pause; the runner treats it as suspend, never failure.
  """
  @callback run_turn(session(), String.t(), map(), keyword()) ::
              {:ok, map()} | {:paused, map()} | {:error, term()}

  @doc """
  Tear the session down. Must be idempotent and never raise. Plain `:ok` is a
  best-effort stop; only `{:ok, :cleanup_proven}` authoritatively proves that
  the provider and its descendants are gone.
  """
  @callback stop_session(session()) :: :ok | {:ok, :cleanup_proven} | {:error, term()}

  @doc "Canonicalize a raw backend event map (usage, rate limits)."
  @callback normalize_event(map()) :: map()

  @doc "Deliver an Executor message into the live session."
  @callback send_operator_message(session(), CodingAgent.operator_payload()) ::
              {:ok, request_id :: integer()} | {:error, term()}

  @doc """
  Out-of-band interrupt of the live process (optional; implemented by
  the persistent-REPL adapter, which is cut via Ctrl+C into its pane).
  """
  @callback interrupt(session()) :: :ok | {:error, term()}

  @doc "MP-E7: non-cancelling mid-turn input, optionally pinned to the expected turn."
  @callback steer(session(), CodingAgent.operator_payload(), expected_turn_id :: String.t() | nil) ::
              {:ok, term()} | {:error, :no_active_turn | :turn_mismatch | term()}

  @doc "MP-E2: answer a held native question on the session that asked it."
  @callback reply_native_question(session(), native_ref :: term(), %{String.t() => [String.t()]}) ::
              :ok | {:error, :not_pending | :session_gone | term()}

  @doc "MP-E2: release a held native question with the non-interactive answer text."
  @callback release_native_question(session(), native_ref :: term(), String.t()) ::
              :ok | {:error, :not_pending | :session_gone | term()}

  @type fork_mode :: :native | :history_copy | :replay
  @type fork_request :: %{
          required(:prompt) => String.t(),
          required(:read_only) => true,
          required(:max_turns) => pos_integer(),
          required(:timeout_ms) => pos_integer()
        }
  @type fork_result :: {:ok, %{fork_id: String.t(), answer: String.t(), usage: map()}} | {:error, term()}

  @doc "Report how the adapter can consult a read-only copy of a session."
  @callback fork_capability() :: fork_mode()

  @doc "Answer from an isolated copy of the supplied session without resuming or changing the parent."
  @callback fork_session(session(), fork_request()) :: fork_result()

  @optional_callbacks interrupt: 1, steer: 3, reply_native_question: 3, release_native_question: 3, fork_capability: 0, fork_session: 2
end
