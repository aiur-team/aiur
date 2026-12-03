defmodule Aiur.Workspace.HookActivity do
  @moduledoc false

  alias Aiur.{Project, Signal}

  @pubsub Aiur.PubSub
  @topic "workspace:hook_activity"

  @spec subscribe() :: :ok | {:error, term()}
  def subscribe, do: Phoenix.PubSub.subscribe(@pubsub, Project.topic(@topic))

  @spec observe(map(), String.t(), pos_integer(), (-> result)) :: result when result: var
  def observe(%{issue_id: issue_id}, name, threshold_ms, fun) when is_binary(issue_id) do
    token = make_ref()
    hook = %{name: name, token: token, started_at: DateTime.utc_now(), started_ms: System.monotonic_time(:millisecond)}
    notify(issue_id, {:started, self(), hook, threshold_ms})

    try do
      fun.()
    after
      notify(issue_id, {:finished, self(), token})
    end
  end

  def observe(_context, _name, _threshold_ms, fun), do: fun.()

  @spec transition(map(), String.t(), term()) :: map()
  def transition(%{pid: pid} = entry, issue_id, {:started, pid, hook, threshold_ms}) do
    remaining = max(threshold_ms - elapsed_ms(hook), 0)
    timer = Process.send_after(self(), message(issue_id, {:slow, pid, hook.token}), remaining)
    Map.put(entry, :workspace_hook, Map.put(hook, :timer, timer))
  end

  def transition(%{pid: pid, workspace_hook: %{token: token, timer: timer}} = entry, _issue_id, {:finished, pid, token}) do
    if is_reference(timer), do: Process.cancel_timer(timer)
    Map.delete(entry, :workspace_hook)
  end

  def transition(%{pid: pid, identifier: identifier, workspace_hook: %{token: token, timer: timer} = hook} = entry, _issue_id, {:slow, pid, token})
      when is_reference(timer) do
    if Process.alive?(pid), do: alert(identifier, hook)
    put_in(entry.workspace_hook.timer, nil)
  end

  def transition(entry, _issue_id, _phase), do: entry

  defp alert(identifier, hook) do
    # Persist centrally so a cold clone holding the reconstruction log lock cannot delay the alert.
    Signal.agent_alert("ticket.#{identifier}.workspace.hook_slow", "##{identifier} workspace hook running #{div(elapsed_ms(hook), 1_000)}s (#{hook.name})",
      issue: identifier,
      workspace: :none,
      needs_attention: true
    )
  end

  @spec public(map()) :: %{name: String.t(), started_at: DateTime.t()} | nil
  def public(%{workspace_hook: hook}) when is_map(hook), do: Map.take(hook, [:name, :started_at])
  def public(_entry), do: nil

  @spec text(%{name: String.t(), started_at: DateTime.t()}) :: String.t()
  def text(%{name: name, started_at: started_at}) do
    seconds = max(DateTime.diff(DateTime.utc_now(), started_at, :second), 0)
    "workspace hook running #{seconds}s (#{name})"
  end

  defp elapsed_ms(hook), do: System.monotonic_time(:millisecond) - hook.started_ms

  defp notify(issue_id, phase) do
    if Process.whereis(@pubsub), do: Phoenix.PubSub.broadcast(@pubsub, Project.topic(@topic), message(issue_id, phase))
  end

  defp message(issue_id, phase), do: {:worker_runtime_info, issue_id, %{workspace_hook: phase}}
end
