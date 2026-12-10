defmodule Aiur.Orchestrator.Reconciler.PreflightBlock do
  @moduledoc """
  Makes a deterministic preflight failure visible and retries it on a changed input.

  A failure that will repeat on the same inputs (the strict skill gate) skips the
  backoff ladder. `announce/2` raises one Command, posts one ticket comment and
  adds the `blocked` marker label. The ticket retries when its config, its
  skills or its labels change, or when the Command is answered; a passing
  preflight clears the marker (#8828).
  """

  require Logger

  alias Aiur.{AgentSkills, Commands, Tracker, WorkflowStore}
  alias Aiur.AgentSkills.Preload
  alias Aiur.Orchestrator.TicketTransition

  @label "blocked"
  # A suspended DecisionStore must not stall reconcile; same bound as the empty-dispatch Commands read.
  @decision_timeout_ms 200

  @doc "Raises the Command, comment and marker once; returns the retry with the Command id."
  @spec announce(map(), map()) :: map()
  def announce(entry, retry) do
    identifier = Map.get(entry, :identifier)
    effects = effects()

    command_id =
      case safe(fn -> effects.request.(payload(identifier, retry), ticket: %{identifier: identifier}, requester: %{kind: :executor, executor_id: "preflight-block"}) end) do
        {:ok, %{decision: %{} = decision}} ->
          Map.get(decision, :decision_id) || Map.get(decision, :id)

        other ->
          Logger.warning("preflight block Command not raised: issue=#{identifier} result=#{inspect(other)}")
          nil
      end

    # Label first, then comment, so a reader who sees the comment sees the marker too.
    background(fn ->
      log(identifier, :label, effects.label.(to_string(identifier), @label))
      log(identifier, :comment, effects.comment.(to_string(identifier), comment(retry)))
    end)

    %{retry | alerted?: true, command_id: command_id}
  end

  @doc "Removes the marker once the preflight passes."
  @spec clear(map(), map()) :: :ok
  def clear(entry, _retry) do
    identifier = to_string(Map.get(entry, :identifier))
    effects = effects()
    background(fn -> log(identifier, :unlabel, effects.unlabel.(identifier, @label)) end)
    :ok
  end

  @doc """
  The skill files whose change can change the outcome: each mapped skill's
  `SKILL.md`, and where each missing one would be installed. Reads every mapped
  skill, so call it once per reported failure, never on the reconcile path.
  """
  @spec skill_paths(map()) :: [Path.t()]
  def skill_paths(entry) do
    with %{} = issue <- Map.get(entry, :issue),
         workspace when is_binary(workspace) <- Map.get(entry, :workspace_path),
         %Preload{mapped: mapped, missing: missing} <- safe(fn -> effects().resolve.(issue, workspace) end) do
      roots = with {:error, _} <- safe(&AgentSkills.install_paths/0), do: []
      Enum.map(mapped, & &1.path) ++ for(skill <- missing, root <- roots, do: Path.join([workspace, root, skill.name, "SKILL.md"]))
    else
      _ -> []
    end
  end

  @doc "A cheap hash of the inputs: the config generation, the ticket's labels and one `File.stat` per skill path."
  @spec fingerprint(map(), [Path.t()]) :: integer()
  def fingerprint(entry, skill_paths) do
    issue = Map.get(entry, :issue)
    labels = for label <- List.wrap(issue && Map.get(issue, :labels)), not String.starts_with?(to_string(label), "agent:"), do: label

    generation =
      case safe(&WorkflowStore.current_with_generation/0) do
        {:ok, _workflow, generation} -> generation
        _ -> nil
      end

    :erlang.phash2({generation, Enum.sort(labels), Enum.map(skill_paths, &stat/1)})
  end

  @doc "Whether the inputs changed or the Command was answered since the failure."
  @spec inputs_changed?(map(), map()) :: boolean()
  def inputs_changed?(entry, retry) do
    fingerprint(entry, Map.get(retry, :skill_paths, [])) != retry[:fingerprint] or (answered?(retry) and not Map.get(retry, :command_answered?, false))
  end

  @doc "Whether the raised Command has left the open states. A read slower than #{@decision_timeout_ms} ms counts as not answered."
  @spec answered?(map()) :: boolean()
  def answered?(%{command_id: id}) when is_binary(id) do
    decision_status = effects().decision_status
    task = Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn -> decision_status.(id) end)

    case Task.yield(task, @decision_timeout_ms) || Task.shutdown(task, :brutal_kill) do
      {:ok, status} when status not in [nil, :open, :deferred, :error] -> true
      _ -> false
    end
  end

  def answered?(_retry), do: false

  defp payload(identifier, retry) do
    %{
      source_id: "preflight-block:#{identifier}",
      question: "Preflight step #{retry.step} fails the same way on every retry for ticket ##{identifier}. Has it been fixed?",
      blocking: false,
      authority: :supervisor_allowed,
      audience: :executor,
      context: %{long_context_markdown: body(retry)}
    }
  end

  defp comment(retry), do: "**Blocked: preflight failed**\n\n" <> body(retry) <> "\n\nAiur retries automatically when the config, the skills or the labels change, or when the Command is answered."

  defp body(retry) do
    status = if retry.exit_status, do: " (exit #{retry.exit_status})", else: ""
    tail = if retry.output_tail in [nil, ""], do: "", else: "\n- Reason: #{retry.output_tail}"
    "- Step: #{retry.step}#{status}#{tail}\n- Fix: #{hint(retry.step)}"
  end

  defp hint("mandatory_skills"), do: "install the missing skills or fix `agent.skills` in the workflow config."
  defp hint(_step), do: "fix the cause named above."

  defp effects do
    Map.merge(
      %{
        request: &Commands.request/2,
        comment: &Tracker.create_comment/2,
        label: &TicketTransition.write_marker(&1, :add, &2, writer: :preflight_block),
        unlabel: &TicketTransition.write_marker(&1, :remove, &2, writer: :preflight_block),
        decision_status: &decision_status/1,
        resolve: &Preload.resolve/2
      },
      Map.new(Application.get_env(:aiur, :preflight_block_effects, %{}))
    )
  end

  defp decision_status(id) do
    case Commands.get(id) do
      {:ok, %{decision: %{decision_status: status}}} -> status
      _ -> nil
    end
  end

  defp background(fun) do
    if Application.get_env(:aiur, :preflight_block_sync, false), do: fun.(), else: Task.Supervisor.start_child(Aiur.TaskSupervisor, fun)
    :ok
  end

  defp stat(path) do
    case File.stat(path, time: :posix) do
      {:ok, %{mtime: mtime, size: size}} -> {mtime, size}
      {:error, _reason} -> nil
    end
  end

  defp log(_identifier, _what, :ok), do: :ok
  defp log(identifier, what, other), do: Logger.warning("preflight block #{what} failed: issue=#{identifier} result=#{inspect(other)}")

  defp safe(fun) do
    fun.()
  rescue
    error -> {:error, error}
  catch
    :exit, reason -> {:error, reason}
  end
end
