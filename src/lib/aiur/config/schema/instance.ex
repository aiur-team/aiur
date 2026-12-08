defmodule Aiur.Config.Schema.Instance.Ignore do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-00 instance.ignore.tickets
    # @config-detail instance.ignore.tickets | array of integers | `[]` | Ticket numbers another instance owns. This daemon does not transition, land, withdraw, alert on, count, or wake its Executor for them; dispatch is unaffected. Hot-reloadable. |
    field(:tickets, {:array, :integer}, default: [])

    # @config-reference config-configuration-00 instance.ignore.labels
    # @config-detail instance.ignore.labels | array of strings | `[]` | Exact labels marking tickets another instance owns. If label data is unavailable, ticket-scoped observers skip conservatively. This daemon does not transition, land, withdraw, alert on, count, or wake its Executor for them; dispatch is unaffected. Hot-reloadable. |
    field(:labels, {:array, :string}, default: [])

    # @config-reference config-configuration-00 instance.ignore.label_prefixes
    # @config-detail instance.ignore.label_prefixes | array of strings | `[]` | Label prefixes marking tickets another instance owns. A prefix such as `nuc` matches `nuc:*` state labels. If label data is unavailable, ticket-scoped observers skip conservatively. This daemon does not transition, land, withdraw, alert on, count, or wake its Executor for them; dispatch is unaffected. Hot-reloadable. |
    field(:label_prefixes, {:array, :string}, default: [])
  end

  @type t :: %__MODULE__{
          tickets: [integer()],
          labels: [String.t()],
          label_prefixes: [String.t()]
        }

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs),
    do: cast(schema, attrs, [:tickets, :labels, :label_prefixes], empty_values: [nil])
end

defmodule Aiur.Config.Schema.Instance do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  alias Aiur.Config.Schema.Instance.Ignore

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-00 instance.mode
    # @config-detail instance.mode | string | `local` | `hosted` adds static startup, reload, and dispatch checks for permission, network, credentials, the effective API-key-only fallback, Remote Control, local panes, and REPL isolation. Authentication for primary routes and account profiles is learned at runtime: unsafe first or later observations fail closed. Claude reauthorizes each action; Codex refuses an unsafe initial account read and later unsafe notifications before subsequent progress, tool calls, or success. Current production backends remain ineligible until #5701. Read once at daemon start; restart to change. |
    field(:mode, :string, default: "local")

    # Operator deployments use the owner's subscription credentials; consumer
    # deployments are restricted to API keys. Kept separate from `mode`, which
    # controls hosted execution isolation rather than billing identity.
    # @config-reference config-configuration-00 instance.deployment_kind
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-detail instance.deployment_kind | string | `operator` | Selects credential owner. Hosted operators may use subscriptions; consumers use API keys only. |
    field(:deployment_kind, :string, default: "operator")

    # @config-reference config-configuration-00 instance.id
    # @config-detail instance.id | string | host and state directory | Stable id used by the shared multi-instance coordination store; read once at boot. Set `AIUR_LEASE_DATABASE_URL` to the same TLS PostgreSQL URL on each instance to enable shared ticket claims, repository leader election, and live-instance heartbeats. Remote certificates must chain to system CA roots; configured-store failures block new dispatch and live-instance reads, except under `instance.ownership: github`, where dispatch continues on the GitHub ownership claim. |
    field(:id, :string)

    # @config-reference config-configuration-00 instance.roster_stale_retention_ms
    # @config-detail instance.roster_stale_retention_ms | integer | 300000 | How long expired instance heartbeats remain in the dashboard and status roster, in milliseconds. |
    field(:roster_stale_retention_ms, :integer, default: 300_000)

    # @config-reference config-configuration-00 instance.owns
    # @config-detail instance.owns | array of maps | `[]` | Ticket rules reserved for this live instance. Each entry has exactly one `label` or positive `ticket`; matching rules apply only while this instance is dispatching. Requires the shared lease store to coordinate live instances. Hot-reloadable. |
    field(:owns, {:array, :map}, default: [])

    # @config-reference config-configuration-00 instance.pool
    # @config-detail instance.pool | boolean | `true` | Whether this instance may dispatch tickets that no live, dispatching instance reserves with `instance.owns`. Hot-reloadable. |
    field(:pool, :boolean, default: true)

    # @config-reference config-configuration-00 instance.ownership
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-detail instance.ownership | string | `off` | `github` makes every agent start, including recycles and PR-anchored units, require a durable ownership ref (`refs/aiur/owners/<ticket>`, `pr-<N>` for PRs): this gateway and daemon must already own it or win its claim, otherwise dispatch is declined and retried next poll. A claim is an expiring lease (`heartbeat_at`, `lease_expires_at`, 30 minutes): the owner renews it every minute while the ticket runs (independent of tracker polling), and any gateway may reclaim a lease that has expired, at the next epoch, by compare-and-set. If renewals keep failing, the run is stopped two minutes before its lease expires, so a reclaim never overlaps it. After a reclaim, the previous owner's `gateway:` label is replaced by the new owner's. For one compatibility release, under `github` only, another lifecycle prefix's active state label (such as `nuc:in-progress`) on a ticket with no lease still holds it; the `human:todo` intake marker never does, and `off` never holds a ticket on ownership. Enable on a drained or quiet gateway. The dispatch gate reads this setting live. The push fence and its socket run in both modes, so a reload takes effect without a restart: under `off` it refuses no push, though a run claimed before the switch keeps renewing its lease and can still be stopped for losing it, and runs started under `off` get no daemon-side PR writes after a switch to `github` until redispatched. In single-project mode, restart after switching from `off` to `github` to start the local ownership view used by startup claim recovery. The owner also gets a `gateway:<slug>` label (blue, created on first use); the ref stays authoritative. If the ref and the label disagree, the ticket is skipped and `system.ownership.ambiguous` fires once per ticket per hour. A `gateway:` label with no ref and no state label is logged as an assignment request, never dispatched. The Postgres lease store becomes optional: with it unset or unreachable, dispatch proceeds on the ownership claim alone, and with it up the run lease still refuses a second concurrent run. Once enabled, an agent whose ref moved to another owner is refused `git push` and `gh pr create/ready/reopen/merge` (exit 77), then stopped with its workspace kept and one `system.ownership.stale_agent` alert; an unreadable ref refuses with exit 75. |
    field(:ownership, :string, default: "off")

    # @config-reference config-configuration-00 instance.role
    # @config-detail instance.role | string | `primary` | `secondary` never claims the repository leader lease; `primary` is eligible to lead on equal terms with other eligible instances when `AIUR_LEASE_DATABASE_URL` is configured. Only the lease holder runs repository-wide landing, quarantine, merge-queue, and main-branch work. Label heals remain scoped to each instance's tracker view. Without a shared store, primary retains single-instance behavior. Read once at daemon start; change it with a restart. |
    field(:role, :string, default: "primary")

    embeds_one(:ignore, Aiur.Config.Schema.Instance.Ignore,
      on_replace: :update,
      defaults_to_struct: true
    )
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:mode, :deployment_kind, :role, :id, :roster_stale_retention_ms, :owns, :pool, :ownership], empty_values: [])
    |> validate_inclusion(:mode, ["local", "hosted"])
    |> validate_inclusion(:deployment_kind, ["operator", "consumer"])
    |> validate_number(:roster_stale_retention_ms, greater_than_or_equal_to: 0)
    |> validate_inclusion(:role, ["primary", "secondary"])
    |> validate_inclusion(:ownership, ["off", "github"])
    |> validate_length(:id, min: 1, max: 200)
    |> validate_owns()
    |> cast_embed(:ignore, with: &Ignore.changeset/2)
  end

  defp validate_owns(changeset) do
    validate_change(changeset, :owns, fn :owns, rules ->
      if Enum.all?(rules, &valid_ownership_rule?/1),
        do: [],
        else: [owns: "must contain maps with exactly one non-empty label or positive ticket"]
    end)
  end

  defp valid_ownership_rule?(%{"label" => label} = rule),
    do: map_size(rule) == 1 and is_binary(label) and String.trim(label) != ""

  defp valid_ownership_rule?(%{"ticket" => ticket} = rule),
    do: map_size(rule) == 1 and is_integer(ticket) and ticket > 0

  defp valid_ownership_rule?(%{label: label} = rule),
    do: map_size(rule) == 1 and is_binary(label) and String.trim(label) != ""

  defp valid_ownership_rule?(%{ticket: ticket} = rule),
    do: map_size(rule) == 1 and is_integer(ticket) and ticket > 0

  defp valid_ownership_rule?(_), do: false
end
