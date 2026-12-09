defmodule Aiur.GitHub.IssuePayload do
  @moduledoc "Normalizes GitHub issue responses using explicit repository and lifecycle policy."

  alias Aiur.{Issue, TrackerIdentity}
  alias Aiur.GitHub.{IssueExecutorOwner, LabelNames, LifecycleStatus}

  # GitHub's issues collection includes pull requests in the shared number
  # space. Drop them while the raw discriminator is still available so they
  # cannot become zero-label tickets eligible for state-label repair.
  @spec normalize_issue_page([map()], context(), term()) :: [Issue.t()]
  def normalize_issue_page(body, ctx, dispatch_revision) do
    body
    |> Enum.reject(&Map.has_key?(&1, "pull_request"))
    |> Enum.map(&normalize_issue(&1, ctx, dispatch_revision))
  end

  @type context :: %{
          owner: String.t(),
          repo: String.t(),
          prefix: String.t(),
          configured_repo: {:ok, {String.t(), String.t()}} | {:error, atom()},
          resolve_state_labels: ([String.t()] -> String.t() | nil)
        }

  @spec normalize_issue(map(), context(), term()) :: Issue.t()
  def normalize_issue(gh_issue, ctx, dispatch_revision \\ nil) when is_map(gh_issue) do
    %{owner: owner, repo: repo, prefix: prefix} = ctx
    number = gh_issue["number"]
    labels = gh_issue["labels"] || []
    label_names = Enum.map(labels, &(&1["name"] || ""))
    state_labels = extract_state_labels(label_names, prefix)

    {lifecycle_status, lifecycle_category} =
      LifecycleStatus.read(gh_issue["state"], Enum.map(label_names, &normalize_label_name/1), state_labels, normalize_label_name(prefix))

    %Issue{
      id: to_string(number),
      identifier: to_string(number),
      tracker_identity: tracker_identity(gh_issue, owner, repo, ctx.configured_repo),
      title: gh_issue["title"],
      description: gh_issue["body"],
      priority: extract_priority(label_names),
      state: extract_state(gh_issue, state_labels, ctx.resolve_state_labels),
      state_labels: state_labels,
      lifecycle_status: lifecycle_status,
      lifecycle_category: lifecycle_category,
      branch_name: nil,
      url: gh_issue["html_url"],
      assignee_id: get_in(gh_issue, ["assignee", "login"]),
      creator_login: get_in(gh_issue, ["user", "login"]),
      creator_id: get_in(gh_issue, ["user", "id"]),
      creator_type: get_in(gh_issue, ["user", "type"]),
      created_via_app?: created_via_app(gh_issue),
      dispatch_revision: dispatch_revision,
      # `dispatch_authorized?: false` means "not verified to dispatch", and the
      # tri-state `dispatch_authorization` starts `:deferred` ("not yet checked")
      # until `authorize_dispatches` resolves it to `:authorized` or `:denied`
      # from a fetched timeline. `:deferred` must never be read as revoked, so a
      # poll that re-normalizes a running issue without (yet) re-verifying it
      # cannot terminate its agent (#2409).
      dispatch_authorized?: false,
      dispatch_authorization: :deferred,
      dispatch_authorization_reason: :provenance_unchecked,
      paused: paused_label?(label_names, prefix),
      parked: parked_label?(label_names, prefix),
      executor_owner: IssueExecutorOwner.from_labels(label_names, prefix),
      queued: queued_label?(label_names, prefix),
      labels: Enum.map(label_names, &String.downcase/1),
      sub_issues: normalized_sub_issues(gh_issue),
      label_descriptions:
        Map.new(labels, fn label -> {String.downcase(label["name"] || ""), label["description"]} end) |> Map.reject(fn {_name, description} -> not is_binary(description) or description == "" end),
      assigned_to_worker: true,
      created_at: parse_datetime(gh_issue["created_at"]),
      closed_at: parse_datetime(gh_issue["closed_at"]),
      updated_at: parse_datetime(gh_issue["updated_at"])
    }
  end

  defp normalized_sub_issues(%{"sub_issues" => issues}) when is_list(issues), do: issues
  defp normalized_sub_issues(%{"subIssues" => %{"nodes" => issues}}) when is_list(issues), do: issues
  defp normalized_sub_issues(_issue), do: nil

  @spec extract_state(map(), [String.t()], String.t(), ([String.t()] -> String.t() | nil)) :: String.t() | nil
  def extract_state(gh_issue, label_names, prefix, resolve) do
    gh_issue
    |> extract_state(extract_state_labels(label_names, prefix), resolve)
  end

  # A zero-label (`[]`) ticket resolves to `nil` here — the `String | nil`
  # contract for blocker state and expected-state checks — and is told apart
  # from a multi-label ticket by the candidate filter on the `Issue.state_labels`
  # list (`degenerate_state_labels?/1`), not on atoms that never escape this
  # module (#2420). A multi-label (`[_, _ | _]`) ticket is itself resolved
  # deterministically by the clause below (#2384).
  # Keep contradictory closed tickets eligible for lifecycle-label cleanup.
  defp extract_state(%{"state" => "closed"}, ["cancelled"], _resolve), do: "cancelled"
  defp extract_state(%{"state" => "closed"}, _state_labels, _resolve), do: "Closed"

  defp extract_state(_gh_issue, [state], _resolve), do: state

  # A ticket carrying two `agent:*` state labels is a broken lifecycle state.
  # `extract_state` used to answer `nil` here, which made every consumer see an
  # "unknown" state — worst of all the CI lifecycle, whose terminal transition
  # would then be skipped and never clear a stale `agent:ci-wait`, stranding the
  # pair as permanently undispatchable (#2366). Resolve the pair deterministically
  # so a state-labeled ticket always has a concrete state.
  defp extract_state(_gh_issue, state_labels, resolve) when is_list(state_labels) and state_labels != [],
    do: resolve.(state_labels)

  defp extract_state(_gh_issue, _state_labels, _resolve), do: nil

  @spec extract_state_labels([String.t()], String.t()) :: [String.t()]
  def extract_state_labels(label_names, prefix) do
    prefix_colon = normalize_label_name("#{prefix}:")

    label_names
    |> Enum.map(&state_label_suffix(&1, prefix_colon))
    |> Enum.reject(&is_nil/1)
    |> Enum.uniq()
    |> Enum.sort()
  end

  @doc "Reads lifecycle status for a previously observed GitHub issue."
  @spec lifecycle_status(String.t() | nil, [String.t()], String.t()) :: {String.t() | nil, String.t() | nil}
  def lifecycle_status(state, labels, prefix) do
    LifecycleStatus.read(state, Enum.map(labels, &normalize_label_name/1), extract_state_labels(labels, prefix), normalize_label_name(prefix))
  end

  @spec extract_priority([String.t()]) :: integer() | nil
  def extract_priority(label_names), do: Enum.find_value(label_names, &parse_priority_label/1)

  @spec parse_priority_label(String.t()) :: integer() | nil
  def parse_priority_label(name) do
    case Regex.run(~r/^priority:(\d+)$/, name) do
      [_, n] -> parse_priority_int(n)
      _ -> nil
    end
  end

  @spec parse_priority_int(String.t()) :: integer() | nil
  def parse_priority_int(n) do
    case Integer.parse(n) do
      {priority, _} -> priority
      :error -> nil
    end
  end

  @spec parse_datetime(String.t() | nil) :: DateTime.t() | nil
  def parse_datetime(nil), do: nil

  def parse_datetime(raw) do
    case DateTime.from_iso8601(raw) do
      {:ok, dt, _offset} -> dt
      _ -> nil
    end
  end

  defp state_label_suffix(name, prefix_colon) do
    normalized = normalize_label_name(name)

    if String.starts_with?(normalized, prefix_colon) do
      normalized
      |> String.replace_prefix(prefix_colon, "")
      |> state_suffix_unless_preserved()
    end
  end

  defp state_suffix_unless_preserved("canceled"), do: "cancelled"

  defp state_suffix_unless_preserved(suffix),
    do: unless(LabelNames.marker_suffix?(suffix), do: suffix)

  defp paused_label?(label_names, prefix) when is_list(label_names) do
    paused_label = normalize_label_name("#{prefix}:paused")

    Enum.any?(label_names, fn name ->
      normalize_label_name(name) == paused_label
    end)
  end

  defp parked_label?(label_names, prefix) when is_list(label_names) do
    parked_label = normalize_label_name("#{prefix}:parked")

    Enum.any?(label_names, fn name ->
      normalize_label_name(name) == parked_label
    end)
  end

  defp queued_label?(label_names, prefix) when is_list(label_names) do
    queued_label = normalize_label_name("#{prefix}:queued")

    Enum.any?(label_names, fn name ->
      normalize_label_name(name) == queued_label
    end)
  end

  defp normalize_label_name(label) when is_binary(label),
    do: String.downcase(String.trim(label))

  defp normalize_label_name(_label), do: ""

  # GitHub reports `performed_via_github_app` (null when not App-created) on
  # every issue. An absent key is unknown provenance, which allowed-contributor
  # intake treats as App-created (fail closed).
  defp created_via_app(gh_issue) do
    if Map.has_key?(gh_issue, "performed_via_github_app"),
      do: not is_nil(gh_issue["performed_via_github_app"]),
      else: nil
  end

  defp tracker_identity(gh_issue, owner, repo, configured) do
    case configured do
      {:ok, {configured_owner, configured_repo}} ->
        case TrackerIdentity.from_github(
               gh_issue,
               {configured_owner, configured_repo},
               {owner, repo}
             ) do
          {:ok, identity} ->
            identity

          {:error, reason} ->
            TrackerIdentity.unjoinable(reason,
              owner: configured_owner,
              repository: configured_repo,
              identifier: Map.get(gh_issue, "number")
            )
        end

      {:error, reason} ->
        TrackerIdentity.unjoinable(reason, identifier: Map.get(gh_issue, "number"))
    end
  end
end
