defmodule Aiur.Linear.Client do
  @moduledoc "Supplies the active Aiur tracker settings to the Linear backend."

  alias Aiur.{Config, Issue}
  alias Aiur.Linear.Backend

  @spec fetch_candidate_issues() :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_candidate_issues do
    tracker = Config.settings!().tracker
    Backend.fetch_candidate_issues(tracker.linear, tracker.active_states)
  end

  @spec fetch_issues_by_states([String.t()], keyword()) :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_issues_by_states(states, opts \\ [])
  def fetch_issues_by_states([], _opts), do: {:ok, []}
  def fetch_issues_by_states(states, opts) when is_list(states), do: Backend.fetch_issues_by_states(settings(), states, opts)

  @spec fetch_issue_states_by_ids([String.t()]) :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_issue_states_by_ids([]), do: {:ok, []}
  def fetch_issue_states_by_ids(ids) when is_list(ids), do: Backend.fetch_issue_states_by_ids(settings(), ids)

  @spec graphql(String.t(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def graphql(query, variables \\ %{}, opts \\ []) when is_binary(query) and is_map(variables) and is_list(opts) do
    Backend.graphql(settings(), query, variables, opts)
  end

  @doc false
  @spec normalize_issue_for_test(map()) :: Issue.t() | nil
  defdelegate normalize_issue_for_test(issue), to: Backend

  @doc false
  @spec normalize_issue_for_test(map(), String.t() | nil) :: Issue.t() | nil
  def normalize_issue_for_test(issue, assignee), do: Backend.normalize_issue_for_test(issue, assignee, &settings/0)

  @doc false
  @spec next_page_cursor_for_test(map()) :: {:ok, String.t()} | :done | {:error, term()}
  defdelegate next_page_cursor_for_test(page_info), to: Backend

  @doc false
  @spec merge_issue_pages_for_test([[Issue.t()]]) :: [Issue.t()]
  defdelegate merge_issue_pages_for_test(issue_pages), to: Backend

  @doc false
  @spec fetch_issue_states_by_ids_for_test([String.t()], (String.t(), map() -> {:ok, map()} | {:error, term()})) :: {:ok, [Issue.t()]} | {:error, term()}
  defdelegate fetch_issue_states_by_ids_for_test(issue_ids, graphql_fun), to: Backend

  defp settings, do: Config.settings!().tracker.linear
end
