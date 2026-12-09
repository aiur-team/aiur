defmodule Aiur.AgentRunner.SkillGate do
  @moduledoc """
  Holds a dispatch whose mandatory skills cannot reach the worker.

  Mapped skills are the role instructions a worker must follow. This gate runs
  after the workspace is prepared and before any session starts. A mapped
  skill with no `SKILL.md` raises an alert naming the ticket, the skills and
  their mapping reasons. Under `agent.skills.strict` the dispatch is blocked
  (held on the preflight pause, so a resume re-checks); otherwise it proceeds.

  A mapped set over `agent.skills.preload_max_bytes` never blocks: the prompt
  inlines what fits and lists the rest to read on demand. It raises one
  attention per distinct over-budget skill set, not per ticket or retry.
  """

  alias Aiur.AgentSkills.Preload
  alias Aiur.Alerts

  @doc """
  `:ok` to start the session, or `{:blocked, message}` under strict mode.

  Options: `:skill_preload` (an already-resolved preload), `:alert_fun`
  (defaults to `Aiur.Alerts.emit_system/2`) and `:worker_host`.
  """
  @spec check(Aiur.Issue.t(), Path.t(), keyword()) :: :ok | {:blocked, String.t()}
  # ponytail: skill files are read from the local filesystem, so a remote (SSH)
  # workspace is not gated; gate it once Preload can read a worker host.
  def check(issue, workspace, opts \\ []) do
    if is_nil(Keyword.get(opts, :worker_host)), do: gate(issue, workspace, opts), else: :ok
  end

  defp gate(issue, workspace, opts) do
    preload = Keyword.get_lazy(opts, :skill_preload, fn -> Preload.resolve(issue, workspace) end)

    alert = Keyword.get(opts, :alert_fun, &Alerts.emit_system/2)
    overflow_alert(issue, workspace, preload, alert)

    case problems(preload) do
      [] ->
        :ok

      problems ->
        detail = Enum.join(problems, "; ")

        if preload.strict? do
          message = "Mandatory skills block dispatch of ##{issue.identifier}: #{detail}. Install the skills or fix agent.skills, then resume."
          alert.("ticket.#{issue.identifier}.skills.blocked", message: message, issue: issue, workspace: workspace, needs_attention: true, severity: "error")
          {:blocked, message}
        else
          message = "Mandatory skills for ##{issue.identifier}: #{detail}. Dispatching anyway (agent.skills.strict is off)."
          alert.("ticket.#{issue.identifier}.skills.warning", message: message, issue: issue, workspace: workspace, severity: "warning")
          :ok
        end
    end
  end

  defp overflow_alert(issue, workspace, %Preload{} = preload, alert) do
    key = {__MODULE__, :overflow, preload.max_bytes, preload.mapped |> Enum.map(& &1.name) |> Enum.sort()}

    if Preload.over_budget?(preload) and :persistent_term.get(key, nil) == nil do
      :persistent_term.put(key, true)
      largest = preload.mapped |> Enum.sort_by(& &1.bytes, :desc) |> Enum.take(3) |> Enum.map_join(", ", &"#{&1.name} #{&1.bytes}")
      names = preload.mapped |> Enum.map(& &1.name) |> Enum.sort() |> Enum.join(", ")

      message =
        "Mapped skills [#{names}] total #{preload.bytes} bytes, over agent.skills.preload_max_bytes #{preload.max_bytes}. " <>
          "Dispatching: #{length(Preload.inlined(preload))} inlined, #{length(preload.overflow)} listed to read on demand. Largest: #{largest}. " <>
          "First seen on ##{issue.identifier}. Raise the budget or trim the mapping."

      alert.("config.skills.over_budget", message: message, workspace: workspace, needs_attention: true, severity: "warning")
    end

    :ok
  end

  defp problems(%Preload{} = preload) do
    # A recommended skill is never mandatory, so its absence neither warns nor blocks here.
    case Enum.reject(preload.missing, &String.starts_with?(&1.reason, "recommended, ")) do
      [] -> []
      skills -> ["not installed: " <> Enum.map_join(skills, ", ", &"#{&1.name} (#{&1.reason})")]
    end
  end
end
