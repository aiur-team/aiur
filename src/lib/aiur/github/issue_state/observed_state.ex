defmodule Aiur.GitHub.IssueState.ObservedState do
  @moduledoc false

  alias Aiur.GitHub.{Issues, IssueState, StatePolicy}

  @spec validate_expected_state(map(), map()) :: :ok | {:error, term()}
  def validate_expected_state(%{opts: opts, prefix: prefix}, issue_body) do
    case reject_held_labels(opts, issue_body) do
      :ok -> validate_state_precondition(opts, issue_body, prefix)
      {:error, _reason} = error -> error
    end
  end

  defp reject_held_labels(opts, issue_body) do
    held = Keyword.get(opts, :refuse_labels, []) |> Enum.map(&IssueState.normalize_label_name/1)

    labels =
      issue_body
      |> Map.get("labels", [])
      |> Enum.map(&IssueState.normalize_label_name(Map.get(&1, "name", "")))

    case Enum.find(held, &(&1 in labels)) do
      nil -> :ok
      label -> {:error, {:operator_hold, label}}
    end
  end

  defp validate_state_precondition(opts, issue_body, prefix) do
    case Keyword.fetch(opts, :expected_state) do
      :error ->
        :ok

      {:ok, :none} ->
        # This precondition concerns labels; closed issues still reach the closed-write guard.
        actual = current_state(Map.delete(issue_body, "state"), prefix)

        if actual == nil do
          :ok
        else
          {:error, {:stale_issue_state, :none, actual}}
        end

      {:ok, expected_state} when is_binary(expected_state) ->
        expected = StatePolicy.normalize_state(expected_state)
        actual = expected_state_observation(issue_body, prefix, expected)

        if actual == expected do
          :ok
        else
          {:error, {:stale_issue_state, expected, actual}}
        end

      {:ok, _invalid} ->
        {:error, :invalid_expected_state}
    end
  end

  defp expected_state_observation(issue_body, _prefix, "closed"), do: Map.get(issue_body, "state")
  defp expected_state_observation(issue_body, prefix, _expected), do: current_state(issue_body, prefix)

  @spec label_names(map()) :: [String.t()]
  def label_names(issue), do: Enum.map(Map.get(issue, "labels", []), &Map.get(&1, "name", ""))

  @spec current_lifecycle_state(map(), String.t()) :: String.t() | nil
  def current_lifecycle_state(issue_body, prefix) do
    known = Enum.map(StatePolicy.known_states(), &StatePolicy.state_label(String.downcase(prefix), &1))
    labels = Enum.filter(Map.get(issue_body, "labels", []), &(IssueState.normalize_label_name(&1["name"]) in known))
    current_state(Map.put(issue_body, "labels", labels), prefix)
  end

  @spec current_state(map(), String.t()) :: String.t() | nil
  def current_state(issue_body, prefix) do
    labels = label_names(issue_body)

    case Issues.extract_state(issue_body, labels, prefix) do
      state when is_binary(state) -> StatePolicy.normalize_state(state)
      nil -> nil
    end
  end
end
