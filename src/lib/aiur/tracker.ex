defmodule Aiur.Tracker do
  @moduledoc """
  Adapter boundary for issue tracker reads and writes.
  """

  alias Aiur.{Config, TestTicketScope}

  @spec with_poll_cycle((-> term())) :: term()
  def with_poll_cycle(fun) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :with_poll_cycle, 1), do: tracker.with_poll_cycle(fun), else: fun.()
  end

  @spec format_preflight_error(term()) :: String.t()
  def format_preflight_error(reason) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :format_preflight_error, 1), do: tracker.format_preflight_error(reason), else: inspect(reason)
  end

  @type open_issue_label_map :: %{
          String.t() => %{optional(:labels) => [String.t()], optional(:updated_at) => DateTime.t() | nil, optional(:label_descriptions) => %{optional(String.t()) => String.t()}}
        }
  @type open_issue_labels_result :: {:ok, open_issue_label_map(), integer()} | :none | {:error, :unsupported}
  @type ticket_pull_request_result ::
          {:ok,
           nil
           | %{
               required(:state) => :open | :closed,
               required(:merged?) => boolean(),
               optional(:number) => pos_integer(),
               optional(:version) => String.t() | nil,
               optional(:head_ref) => String.t() | nil,
               optional(:head_sha) => String.t() | nil,
               optional(:head_updated_at) => String.t() | nil,
               optional(:base_ref) => String.t() | nil,
               optional(:merge_commit_sha) => String.t() | nil
             }}
          | {:error, term()}
  @type issue_closure_result :: {:ok, %{open?: boolean(), state_reason: String.t() | nil}} | {:error, term()}

  @doc "Reads native prerequisite IDs, failing closed on unsupported trackers."
  @spec blocked_by(String.t()) :: {:ok, [String.t()]} | {:error, term()}
  def blocked_by(issue_id) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :blocked_by, 1), do: dispatch_blocked_by(tracker, issue_id), else: {:error, :unsupported}
  end

  @doc "Reads native prerequisites from the tracker's cache without revalidation."
  @spec cached_blocked_by(Aiur.Issue.t()) :: {:ok, Aiur.Issue.t()} | {:error, term()}
  def cached_blocked_by(%Aiur.Issue{} = issue) do
    tracker = adapter()

    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :cached_blocked_by, 1),
      do: tracker.cached_blocked_by(issue),
      else: {:error, :unsupported}
  end

  defp dispatch_blocked_by(tracker, issue_id), do: tracker.blocked_by(issue_id)

  @doc "Reads closure evidence, failing closed when the tracker does not support it."
  @spec issue_closure(String.t(), pos_integer()) :: issue_closure_result()
  def issue_closure(issue_id, max_age_ms) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :issue_closure, 2), do: tracker.issue_closure(issue_id, max_age_ms), else: {:error, :unsupported}
  end

  @doc "Like `issue_closure/2`, attributing the read to `caller` where the tracker meters reads."
  @spec issue_closure(String.t(), pos_integer(), String.t()) :: issue_closure_result()
  def issue_closure(issue_id, max_age_ms, caller) do
    tracker = adapter()

    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :issue_closure, 3),
      do: tracker.issue_closure(issue_id, max_age_ms, caller),
      else: issue_closure(issue_id, max_age_ms)
  end

  @doc "Reads open-issue labels already observed by the tracker, without a remote request."
  @spec open_issue_labels(pos_integer()) :: open_issue_labels_result()
  def open_issue_labels(max_age_ms) do
    tracker_adapter = adapter()

    if Code.ensure_loaded?(tracker_adapter) and function_exported?(tracker_adapter, :open_issue_labels, 1) do
      tracker_adapter.open_issue_labels(max_age_ms)
    else
      {:error, :unsupported}
    end
  end

  @doc "Reads an issue's label timeline; a tracker without one reports no events."
  @spec label_timeline(Aiur.Issue.t()) :: {:ok, [map()]} | {:error, term()}
  def label_timeline(issue) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :label_timeline, 1), do: tracker.label_timeline(issue), else: {:ok, []}
  end

  @doc "Returns the optional tracker reads used to reconcile operator hold labels."
  @spec operator_hold_reader() :: {:ok, Aiur.Tracker.IssueTracker.operator_hold_reader()} | :unsupported
  def operator_hold_reader do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :operator_hold_reader, 0), do: {:ok, tracker.operator_hold_reader()}, else: :unsupported
  end

  @type unlabelled_open_issues_result :: {:ok, [String.t()]} | :none

  @doc "Reads unlabelled ticket numbers from the latest completed supply projection."
  @spec unlabelled_open_issues(pos_integer()) :: unlabelled_open_issues_result()
  def unlabelled_open_issues(max_age_ms) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :unlabelled_open_issues, 1), do: tracker.unlabelled_open_issues(max_age_ms), else: :none
  end

  @doc "Lists open issues remotely to renew `open_issue_labels/1`; it selects no dispatch candidates."
  @spec refresh_open_issue_labels() :: :ok | {:error, term()}
  def refresh_open_issue_labels do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :refresh_open_issue_labels, 0), do: tracker.refresh_open_issue_labels(), else: {:error, :unsupported}
  end

  @doc "Reads a ticket's delivered PR evidence without a remote request; unsupported adapters return nil."
  @spec ticket_pull_request(String.t()) :: ticket_pull_request_result()
  def ticket_pull_request(issue_id) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :ticket_pull_request, 1), do: tracker.ticket_pull_request(issue_id), else: {:ok, nil}
  end

  @doc "Resolves a closed ticket's merged PR remotely; callers must keep this off dispatch paths."
  @spec resolve_ticket_pull_request(String.t(), keyword()) :: ticket_pull_request_result()
  def resolve_ticket_pull_request(issue_id, opts \\ []) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :resolve_ticket_pull_request, 2), do: tracker.resolve_ticket_pull_request(issue_id, opts), else: {:error, :unsupported}
  end

  @spec fetch_candidate_issues() :: {:ok, [term()]} | {:error, term()}
  def fetch_candidate_issues do
    adapter().fetch_candidate_issues() |> TestTicketScope.filter_result()
  end

  @doc "Fetches candidates with adapter-owned filtering and cache validation, or preserves the caller's cache."
  @spec fetch_candidate_issues_conditional(map()) :: {:ok, [term()], map()} | {:error, term()}
  def fetch_candidate_issues_conditional(cache) do
    tracker = adapter()

    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :fetch_candidate_issues_conditional, 1) do
      tracker.fetch_candidate_issues_conditional(cache)
    else
      with {:ok, issues} <- fetch_candidate_issues(), do: {:ok, issues, cache}
    end
  end

  @doc "Hydrates dispatch prerequisites; missing config and adapters without hydration preserve the issue."
  @spec hydrate_blocked_by(Aiur.Issue.t()) :: {:ok, Aiur.Issue.t()} | {:error, term()}
  def hydrate_blocked_by(issue) do
    with {:ok, %{tracker: %{kind: kind}}} <- Config.settings(),
         tracker = Aiur.Tracker.Registry.adapter_for(kind),
         true <- Code.ensure_loaded?(tracker) and function_exported?(tracker, :hydrate_blocked_by, 1) do
      tracker.hydrate_blocked_by(issue)
    else
      _ -> {:ok, issue}
    end
  end

  @doc "Runs an operation under the adapter's transient retry policy when provided."
  @spec with_transient_retry((-> term()), keyword()) :: term()
  def with_transient_retry(fun, opts) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :with_transient_retry, 2), do: tracker.with_transient_retry(fun, opts), else: fun.()
  end

  @spec fetch_issues_by_states([String.t()]) :: {:ok, [term()]} | {:error, term()}
  def fetch_issues_by_states(states) do
    adapter().fetch_issues_by_states(states) |> TestTicketScope.filter_result()
  end

  @spec fetch_issues_by_states([String.t()], keyword()) :: {:ok, [term()]} | {:error, term()}
  def fetch_issues_by_states(states, opts) do
    adapter().fetch_issues_by_states(states, opts) |> TestTicketScope.filter_result()
  end

  @spec fetch_issue_states_by_ids([String.t()]) :: {:ok, [term()]} | {:error, term()}
  def fetch_issue_states_by_ids(issue_ids) do
    adapter().fetch_issue_states_by_ids(issue_ids) |> TestTicketScope.filter_result()
  end

  @doc "Returns whether labels contain a state owned by another tracker lane."
  @spec foreign_state_label?([String.t()]) :: boolean()
  def foreign_state_label?(labels) do
    tracker_adapter = adapter()

    if Code.ensure_loaded?(tracker_adapter) and function_exported?(tracker_adapter, :foreign_state_label?, 1),
      do: tracker_adapter.foreign_state_label?(labels),
      else: false
  end

  @spec fetch_issue_states_by_ids_conditional([String.t()], map()) ::
          {:ok, [term()], map()} | {:error, term()} | {:error, term(), map()}
  def fetch_issue_states_by_ids_conditional(issue_ids, cache) do
    tracker_adapter = adapter()

    if Code.ensure_loaded?(tracker_adapter) and
         function_exported?(tracker_adapter, :fetch_issue_states_by_ids_conditional, 2) do
      dispatch_fetch_issue_states_by_ids_conditional(tracker_adapter, issue_ids, cache)
      |> TestTicketScope.filter_result()
    else
      with {:ok, issues} <- tracker_adapter.fetch_issue_states_by_ids(issue_ids),
           do: TestTicketScope.filter_result({:ok, issues, cache})
    end
  end

  @spec dispatch_fetch_issue_states_by_ids_conditional(module(), [String.t()], map()) ::
          {:ok, [term()], map()} | {:error, term()} | {:error, term(), map()}
  defp dispatch_fetch_issue_states_by_ids_conditional(tracker_adapter, issue_ids, cache) do
    tracker_adapter.fetch_issue_states_by_ids_conditional(issue_ids, cache)
  end

  @spec create_comment(String.t(), String.t()) :: :ok | {:error, term()}
  def create_comment(issue_id, body) do
    adapter().create_comment(issue_id, body)
  end

  @doc "Creates an issue with its initial labels in the same write."
  @spec create_issue(map(), keyword()) :: {:ok, map()} | {:error, term()}
  def create_issue(attrs, opts \\ []) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :create_issue, 2), do: tracker.create_issue(attrs, opts), else: {:error, :unsupported}
  end

  @doc "Reconciles an uncertain issue creation against an exact body marker."
  @spec find_issue(String.t(), keyword()) :: {:ok, map() | nil} | {:error, term()}
  def find_issue(marker, opts \\ []) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :find_issue, 2), do: tracker.find_issue(marker, opts), else: {:error, :unsupported}
  end

  @doc "Reopens a closed issue; trackers that never auto-close an issue have nothing to undo."
  @spec reopen_issue(String.t()) :: :ok | {:error, term()}
  def reopen_issue(issue_id) do
    tracker_adapter = adapter()
    if Code.ensure_loaded?(tracker_adapter) and function_exported?(tracker_adapter, :reopen_issue, 1), do: tracker_adapter.reopen_issue(issue_id), else: :ok
  end

  @spec update_issue_state(String.t(), String.t()) :: :ok | {:error, term()}
  def update_issue_state(issue_id, state_name) do
    adapter().update_issue_state(issue_id, state_name)
  end

  @spec update_issue_state(String.t(), String.t(), expected_state: String.t() | :none) :: :ok | {:error, term()}
  def update_issue_state(issue_id, state_name, opts)
      when is_binary(issue_id) and is_binary(state_name) and is_list(opts) do
    tracker_adapter = adapter()

    cond do
      Code.ensure_loaded?(tracker_adapter) and
          function_exported?(tracker_adapter, :update_issue_state, 3) ->
        dispatch_update_issue_state(tracker_adapter, issue_id, state_name, opts)

      opts == [] ->
        tracker_adapter.update_issue_state(issue_id, state_name)

      true ->
        {:error, :expected_state_unsupported}
    end
  end

  @spec dispatch_update_issue_state(module(), String.t(), String.t(), keyword()) ::
          :ok | {:error, term()}
  defp dispatch_update_issue_state(tracker_adapter, issue_id, state_name, opts) do
    tracker_adapter.update_issue_state(issue_id, state_name, opts)
  end

  @spec ensure_labels([String.t()]) :: :ok | {:error, term()}
  def ensure_labels(labels) do
    tracker = adapter()
    if Code.ensure_loaded?(tracker) and function_exported?(tracker, :ensure_labels, 1), do: tracker.ensure_labels(labels), else: {:error, :unsupported}
  end

  @spec add_label(String.t(), String.t()) :: :ok | {:error, term()}
  def add_label(issue_id, label) do
    adapter().add_label(issue_id, label)
  end

  @spec remove_label(String.t(), String.t()) :: :ok | {:error, term()}
  def remove_label(issue_id, label) do
    adapter().remove_label(issue_id, label)
  end

  @spec fetch_classified_issue_comments(String.t() | integer()) :: {:ok, [map()]} | {:error, term()}
  def fetch_classified_issue_comments(issue_id) do
    adapter().fetch_classified_issue_comments(issue_id)
  end

  @spec fetch_classified_pr_review_comments(String.t() | integer()) :: {:ok, [map()]} | {:error, term()}
  @deprecated "Use Aiur.CodeHost.fetch_classified_pr_review_comments/1"
  def fetch_classified_pr_review_comments(pr_number), do: Aiur.CodeHost.fetch_classified_pr_review_comments(pr_number)

  @spec fetch_classified_pr_reviews(String.t() | integer()) :: {:ok, [map()]} | {:error, term()}
  @deprecated "Use Aiur.CodeHost.fetch_classified_pr_reviews/1"
  def fetch_classified_pr_reviews(pr_number), do: Aiur.CodeHost.fetch_classified_pr_reviews(pr_number)

  @spec fetch_unaddressed_pr_review_thread_comments(String.t() | integer()) ::
          {:ok, [map()]} | {:error, term()}
  @deprecated "Use Aiur.CodeHost.fetch_unaddressed_pr_review_thread_comments/1"
  def fetch_unaddressed_pr_review_thread_comments(pr_number), do: Aiur.CodeHost.fetch_unaddressed_pr_review_thread_comments(pr_number)

  @spec fetch_open_pull_request_for_branch(String.t() | integer()) ::
          {:ok, map() | nil} | {:error, term()}
  @deprecated "Use Aiur.CodeHost.fetch_open_pull_request_for_branch/1"
  def fetch_open_pull_request_for_branch(issue_id), do: Aiur.CodeHost.fetch_open_pull_request_for_branch(issue_id)

  @spec fetch_open_pull_requests_for_branch(String.t() | integer()) ::
          {:ok, [map()]} | {:error, term()}
  @deprecated "Use Aiur.CodeHost.fetch_open_pull_requests_for_branch/1"
  def fetch_open_pull_requests_for_branch(issue_id), do: Aiur.CodeHost.fetch_open_pull_requests_for_branch(issue_id)

  @spec project_identity() :: String.t() | nil
  def project_identity do
    tracker_adapter = adapter()

    if Code.ensure_loaded?(tracker_adapter) and function_exported?(tracker_adapter, :project_identity, 0) do
      tracker_adapter.project_identity()
    end
  end

  @spec clone_url() :: String.t() | nil
  def clone_url, do: optional_workspace_callback(:clone_url)

  @spec workspace_repo_segment() :: String.t() | nil
  def workspace_repo_segment, do: optional_workspace_callback(:workspace_repo_segment)

  defp optional_workspace_callback(callback) do
    tracker_adapter = adapter()
    if Code.ensure_loaded?(tracker_adapter) and function_exported?(tracker_adapter, callback, 0), do: apply(tracker_adapter, callback, [])
  end

  @spec adapter() :: module()
  def adapter do
    Aiur.Tracker.Registry.adapter_for(Config.settings!().tracker.kind)
  end
end
