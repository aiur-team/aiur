defmodule Aiur.LandingWatch.TicketLookup do
  @moduledoc false

  alias Aiur.GitHub.Client
  alias Aiur.{Instance, Orchestrator, ReviewPolicy}
  alias Aiur.LandingWatch.LocalRead
  alias Aiur.TicketBranch

  @ticket_states ["rework", "in-progress", "todo", "human-review", "ci-wait", "merging", "error"]

  @spec fetch(map(), keyword()) :: {:ok, String.t(), String.t(), boolean(), boolean()} | {:error, term()}
  def fetch(observation, opts) do
    case TicketBranch.ticket_id(get_in(observation.rest || %{}, ["head", "ref"])) do
      nil ->
        {:error, :pull_request_not_linked_to_ticket_branch}

      issue ->
        if Instance.skip?(issue, nil, :landing_watch), do: {:ok, issue, "foreign", false, false}, else: lookup(issue, opts)
    end
  end

  @doc "The ticket's state, for a caller that already knows its number."
  @spec ticket(String.t(), keyword()) :: {:ok, String.t(), String.t(), boolean(), boolean()} | {:error, term()}
  def ticket(issue, opts), do: lookup(issue, opts)

  @spec same_repo?(map()) :: boolean()
  def same_repo?(%{state: "OPEN", rest: %{} = pr}),
    do: is_binary(ReviewPolicy.ticket_ref(pr, get_in(pr, ["base", "repo", "full_name"])))

  def same_repo?(observation), do: not Map.has_key?(observation, :state)

  @spec live_worker?(String.t()) :: boolean() | :unknown
  def live_worker?(issue) do
    GenServer.call(Orchestrator.server(), {:landing_worker_live, issue}, 1_000)
  catch
    :exit, _ -> :unknown
  end

  # "foreign" matches no landing state, so callers neither enqueue, withdraw nor route rework for it.
  defp lookup(issue, opts) do
    case LocalRead.run(Keyword.get(opts, :ticket_state_fun, &fetch_state/2), [issue, opts], opts) do
      {:ok, %{state: state, paused?: paused?, held?: held?}} -> {:ok, issue, state, paused?, held?}
      {:ok, %{state: state, paused?: paused?}} -> {:ok, issue, state, paused?, false}
      {:ok, state} -> {:ok, issue, state, false, false}
      {:error, _} = error -> error
      _ -> {:error, :ticket_state_unavailable}
    end
  end

  defp fetch_state(issue, opts) do
    with {:ok, raw, _freshness} <- Client.fetch_issue_raw_conditional(issue, Keyword.put(opts, :revalidate, true)) do
      names = Enum.map(Map.get(raw, "labels", []), &Map.get(&1, "name"))
      prefix = prefix()
      # Gating states win while label edits add before removing the old state.
      {:ok,
       %{
         state: if(Instance.skip?(issue, names, :landing_watch), do: "foreign", else: Enum.find(@ticket_states, "other", &("#{prefix}:#{&1}" in names))),
         paused?: "#{prefix}:paused" in names,
         held?: "#{prefix}:parked" in names or Enum.any?(names, &String.starts_with?(&1, "#{prefix}:executor:"))
       }}
    end
  end

  defp prefix, do: Aiur.Config.settings!().tracker.github.label_prefix
end
