defmodule AiurWeb.OperatorControlCenter.VoiceTargetResolver do
  @moduledoc """
  The dashboard's answer to `AiurWeb.VoiceTargetResolver`: voice accepts a
  target only where the dashboard's own Send would.

    * worker — a matching running entry with a unique issue identifier, from
      the same cached payload the agent drawer reads (`AgentLogModal`).
    * command — the Command still takes an answer (`DecisionAction`), read
      through the `Aiur.Commands` facade, at the version the client saw.
    * command revision — the Command has an answer, at the version the client saw.
  """

  @behaviour AiurWeb.VoiceTargetResolver

  alias Aiur.{Commands, TrackerIdentity}
  alias AiurWeb.EndpointConfig
  alias AiurWeb.OperatorControlCenter.{AgentLogModal, DecisionAction, PayloadLoader}

  @github_ticket ~r/\A([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)#([1-9][0-9]*)\z/

  @impl true
  def worker(ticket) do
    payload = payload_fun().()

    case running_entry(payload, ticket) do
      nil ->
        {:error, :target_not_found}

      %{issue_identifier: identifier} ->
        if AgentLogModal.unique_running_target?(payload, identifier), do: :ok, else: {:error, :target_not_writable}
    end
  end

  defp running_entry(payload, ticket) do
    case Regex.run(@github_ticket, ticket, capture: :all_but_first) do
      [owner, repo, number] -> github_entry(payload, String.downcase(owner), String.downcase(repo), number)
      nil -> AgentLogModal.find_running_entry(payload, ticket)
    end
  end

  defp github_entry(%{fleet: %{running: running}}, owner, repo, number) when is_list(running) do
    Enum.find(running, fn
      %{tracker_identity: %TrackerIdentity{identifier: ^number} = identity} ->
        match?({:github, ^owner, ^repo, _provider_id}, TrackerIdentity.github_key(identity))

      _entry ->
        false
    end)
  end

  defp github_entry(_payload, _owner, _repo, _number), do: nil

  @impl true
  def command(decision_id, expected_version),
    do: command_state(decision_id, expected_version, &DecisionAction.answerable?/1)

  @impl true
  def command_revision(decision_id, expected_version),
    do: command_state(decision_id, expected_version, &(not is_nil(&1.answer)))

  defp command_state(decision_id, expected_version, eligible?) do
    case Commands.get(decision_id, store: decision_store()) do
      {:ok, %{decision: decision}} ->
        if eligible?.(decision) and expected_version in [nil, decision.version], do: :ok, else: {:error, :target_stale}

      {:error, :not_found} ->
        {:error, :target_not_found}

      {:error, {:invalid_decision_id, _reason}} ->
        {:error, :target_not_found}

      # Unavailable or partial store: the Command's state is unknowable, not gone.
      {:error, _unavailable} ->
        {:error, :unknown}
    end
  end

  defp payload_fun, do: EndpointConfig.get(:voice_target_payload_fun) || fn -> PayloadLoader.load(:cached) end
  defp decision_store, do: EndpointConfig.get(:decision_store) || Commands.default_store()
end
