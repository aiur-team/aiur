defmodule Aiur.Memory.Tracker do
  @moduledoc """
  In-memory tracker adapter used for tests and local development.
  """

  @behaviour Aiur.Tracker.IssueTracker

  @spec config_module() :: module()
  def config_module, do: Aiur.Memory.Config

  alias Aiur.Issue
  alias Aiur.Tracker.StateAdmission

  @spec blocked_by(String.t()) :: {:ok, [String.t()]} | {:error, term()}
  def blocked_by(issue_id) do
    case Enum.find(issue_entries(), &matching_issue?(&1, issue_id)) do
      nil -> {:error, :issue_not_found}
      issue -> {:ok, Enum.map(issue.blocked_by, & &1.id)}
    end
  end

  @spec ticket_pull_request(String.t()) :: Aiur.Tracker.ticket_pull_request_result()
  def ticket_pull_request(_issue_id), do: {:ok, nil}

  @spec open_issue_labels(pos_integer()) :: Aiur.Tracker.open_issue_labels_result()
  def open_issue_labels(_max_age_ms) do
    labels = Map.new(issue_entries(), &{&1.id, %{labels: &1.labels, updated_at: &1.updated_at}})
    {:ok, labels, System.system_time(:millisecond)}
  end

  @spec issue_closure(String.t(), pos_integer()) :: Aiur.Tracker.issue_closure_result()
  def issue_closure(_issue_id, _max_age_ms), do: {:error, :unsupported}

  @spec project_identity() :: String.t() | nil
  def project_identity, do: "memory"

  @spec default_prompt_template() :: String.t()
  def default_prompt_template do
    """
    You are working on an issue.

    Identifier: {{ issue.identifier }}
    Title: {{ issue.title }}

    Body:
    {% if issue.description %}
    {{ issue.description }}
    {% else %}
    No description provided.
    {% endif %}
    """
  end

  @spec fetch_candidate_issues() :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_candidate_issues do
    {:ok, issue_entries()}
  end

  @doc "Adds a development-seeded issue to the configured in-memory tracker."
  @spec add_issue(Issue.t()) :: :ok | {:error, :duplicate_id | :duplicate_identifier}
  def add_issue(%Issue{} = issue) do
    issues = configured_issues()

    cond do
      Enum.any?(issues, fn
        %Issue{id: id} -> id == issue.id
        _ -> false
      end) ->
        {:error, :duplicate_id}

      Enum.any?(issues, fn
        %Issue{identifier: identifier} -> identifier == issue.identifier
        _ -> false
      end) ->
        {:error, :duplicate_identifier}

      true ->
        Application.put_env(:aiur, :memory_tracker_issues, issues ++ [issue])
        send_event({:memory_tracker_issue_added, issue})
        :ok
    end
  end

  @spec fetch_issues_by_states([String.t()]) :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_issues_by_states(state_names) do
    fetch_issues_by_states(state_names, [])
  end

  @spec fetch_issues_by_states([String.t()], keyword()) :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_issues_by_states(state_names, _opts) do
    normalized_states =
      state_names
      |> Enum.map(&normalize_state/1)
      |> MapSet.new()

    {:ok,
     Enum.filter(issue_entries(), fn %Issue{state: state} ->
       MapSet.member?(normalized_states, normalize_state(state))
     end)}
  end

  @spec fetch_issue_states_by_ids([String.t()]) :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_issue_states_by_ids(issue_ids) do
    wanted_ids = MapSet.new(issue_ids)

    {:ok,
     Enum.filter(issue_entries(), fn %Issue{id: id} ->
       MapSet.member?(wanted_ids, id)
     end)}
  end

  @spec create_comment(String.t(), String.t()) :: :ok | {:error, term()}
  def create_comment(issue_id, body) do
    send_event({:memory_tracker_comment, issue_id, body})
    :ok
  end

  @spec fetch_classified_issue_comments(String.t() | integer()) :: {:ok, [map()]}
  def fetch_classified_issue_comments(_issue_id), do: {:ok, []}

  @spec update_issue_state(String.t(), String.t()) :: :ok | {:error, term()}
  def update_issue_state(issue_id, state_name) do
    send_event({:memory_tracker_state_update, issue_id, state_name})
    :ok
  end

  @spec update_issue_state(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def update_issue_state(issue_id, state_name, opts)
      when is_binary(issue_id) and is_binary(state_name) and is_list(opts) do
    case Keyword.get(opts, :expected_state, :any) do
      expected when is_binary(expected) or expected in [:none, :any] ->
        :global.trans({{__MODULE__, :issues}, self()}, fn -> update_issue_state_if_current(issue_id, state_name, expected) end, [node()])

      _invalid ->
        {:error, :invalid_expected_state}
    end
  end

  @spec ensure_labels([String.t()]) :: :ok | {:error, term()}
  def ensure_labels(labels) do
    send_event({:memory_tracker_ensure_labels, labels})
    :ok
  end

  @spec add_label(String.t(), String.t()) :: :ok | {:error, term()}
  def add_label(issue_id, label) do
    send_event({:memory_tracker_add_label, issue_id, label})
    :ok
  end

  @spec remove_label(String.t(), String.t()) :: :ok | {:error, term()}
  def remove_label(issue_id, label) do
    :global.trans({{__MODULE__, :issues}, self()}, fn -> remove_configured_label(issue_id, label) end, [node()])
    send_event({:memory_tracker_remove_label, issue_id, label})
    :ok
  end

  defp remove_configured_label(issue_id, label) do
    issues =
      Enum.map(configured_issues(), fn
        %Issue{} = issue -> remove_issue_label(issue, issue_id, label)
        other -> other
      end)

    Application.put_env(:aiur, :memory_tracker_issues, issues)
  end

  defp update_issue_state_if_current(issue_id, state_name, expected_state) do
    issues = configured_issues()

    case Enum.find_index(issues, &matching_issue?(&1, issue_id)) do
      nil ->
        {:error, :issue_not_found}

      index ->
        update_memory_state(issues, index, issue_id, state_name, expected_state)
    end
  end

  defp update_memory_state(issues, index, issue_id, state_name, expected_state) do
    current = Enum.at(issues, index).state
    expected = if is_binary(expected_state), do: normalize_state_slug(expected_state), else: expected_state
    actual = normalize_state_slug(current)

    with :ok <- check_expected_state(expected, actual),
         :ok <- StateAdmission.check(current, state_name) do
      next = if state_name == "unlabelled", do: nil, else: state_name
      Application.put_env(:aiur, :memory_tracker_issues, List.update_at(issues, index, &%{&1 | state: next}))
      update_issue_state(issue_id, state_name)
    end
  end

  defp check_expected_state(expected, actual) when expected in [:any, actual] or (expected == :none and actual == ""), do: :ok
  defp check_expected_state(expected, actual), do: {:error, {:stale_issue_state, expected, actual}}

  defp matching_issue?(%Issue{} = issue, issue_id) do
    Issue.identifier_matches?(issue.id, issue.identifier, issue_id)
  end

  defp matching_issue?(_issue, _issue_id), do: false

  defp remove_issue_label(issue, issue_id, label) do
    if Issue.identifier_matches?(issue.id, issue.identifier, issue_id) do
      labels = Enum.reject(issue.labels, &(&1 == label))
      %{issue | labels: labels, paused: issue.paused and not String.ends_with?(label, ":paused"), parked: issue.parked and not String.ends_with?(label, ":parked")}
    else
      issue
    end
  end

  defp configured_issues do
    Application.get_env(:aiur, :memory_tracker_issues, [])
  end

  defp issue_entries do
    Enum.filter(configured_issues(), &match?(%Issue{}, &1))
  end

  defp send_event(message) do
    recipient = Process.get(:memory_tracker_recipient) || Application.get_env(:aiur, :memory_tracker_recipient)

    case recipient do
      pid when is_pid(pid) -> send(pid, message)
      _ -> :ok
    end
  end

  defp normalize_state(state) when is_binary(state) do
    state
    |> String.trim()
    |> String.downcase()
  end

  defp normalize_state(_state), do: ""

  defp normalize_state_slug(state) do
    state
    |> normalize_state()
    |> String.replace(~r/[\s_]+/, "-")
  end
end
