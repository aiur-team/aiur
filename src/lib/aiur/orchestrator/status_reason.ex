defmodule Aiur.Orchestrator.StatusReason do
  @moduledoc false

  @type t ::
          :awaiting_dispatch
          | :prewarm_blocked
          | :orphaned_claim
          | :stale_claim
          | :workspace_retained
          | {:workspace_retained, String.t(), pos_integer(), atom()}
          | :workspace_ownership_waiting
          | {:executor_owned, String.t()}
          | {:workspace_ownership_waiting, String.t(), pos_integer(), atom()}
          | {:latched, non_neg_integer(), non_neg_integer()}
          | {:claim_released, atom() | String.t(), non_neg_integer() | nil}
          | {:transient, String.t() | nil, non_neg_integer() | nil}
          | {:paused, atom() | String.t() | nil}
          | {:paused, atom() | String.t() | nil, t()}
          | {:preflight_blocked, String.t(), integer() | nil, String.t()}
          | {:before_run_retry, String.t(), integer() | nil, pos_integer(), non_neg_integer(), term()}
          | {:backends, [{String.t(), :available | :limited | {:held, atom()}}]}

  @spec for_idle(boolean(), term(), non_neg_integer(), non_neg_integer()) :: t()
  def for_idle(_prewarm_blocked?, :lifetime, lifetime, maximum) when is_integer(lifetime) and is_integer(maximum),
    do: {:latched, lifetime, maximum}

  def for_idle(true, _trip, _lifetime, _maximum), do: :prewarm_blocked

  def for_idle(false, _trip, _lifetime, _maximum), do: :awaiting_dispatch

  @spec for_retry(String.t() | nil, non_neg_integer() | nil) :: t()
  def for_retry(error, due_in_ms), do: {:transient, error, due_in_ms}

  @spec for_claim_release(atom() | String.t(), non_neg_integer() | nil) :: t()
  def for_claim_release(cause, retry_in_ms), do: {:claim_released, cause, retry_in_ms}

  @spec for_pause(atom() | String.t() | nil) :: t()
  def for_pause(reason), do: {:paused, reason}

  @spec for_paused_retry(atom() | String.t() | nil, String.t() | nil, non_neg_integer() | nil) :: t()
  def for_paused_retry(reason, error, due_in_ms), do: {:paused, reason, for_retry(error, due_in_ms)}

  @spec render(t()) :: String.t()
  def render(:awaiting_dispatch), do: "awaiting-dispatch"
  def render(:prewarm_blocked), do: "prewarm-blocked"
  def render(:orphaned_claim), do: "orphaned claim: no live agent"
  def render(:stale_claim), do: "stale in-progress claim: no live agent"
  def render(:workspace_retained), do: "workspace retained; awaiting safe release"
  def render(:workspace_ownership_waiting), do: "workspace ownership held; awaiting safe release"
  def render({:executor_owned, owner}), do: "Executor-owned by #{owner}; no fleet slot"

  def render({reason, ticket, generation, proof}) when reason in [:workspace_ownership_waiting, :workspace_retained] do
    detail =
      case proof do
        :same_boot ->
          "unknown local provider; awaiting independent exit proof"

        :boot_changed_release_pending ->
          "local host reboot proved provider exit; audit/release pending, retry with aiur workspace-recover #{ticket} #{generation}"

        :boot_probe_unavailable ->
          "unknown local provider; host boot proof unavailable"

        :remote ->
          "unknown remote provider; exit unproven"

        :not_recorded ->
          "unknown provider; exit proof not recorded"

        :tracked_provider ->
          "tracked provider still reaping"
      end

    prefix = if reason == :workspace_retained, do: "workspace retained", else: "workspace ownership held"
    "#{prefix} (generation #{generation}): #{detail}"
  end

  def render({:latched, lifetime, maximum}), do: "latched #{lifetime}/#{maximum}"

  def render({:claim_released, cause, retry_in_ms}) do
    retry = if is_integer(retry_in_ms), do: "; automatic re-claim #{format_duration(retry_in_ms)}", else: ""
    "claim released: #{humanize(cause)}#{retry}"
  end

  def render({:transient, error, due_in_ms}) do
    detail = if is_binary(error) and error != "", do: ": #{compact(error)}", else: ""
    retry = if is_integer(due_in_ms), do: ", retry #{format_duration(due_in_ms)}", else: ""
    "transient#{detail}#{retry}"
  end

  def render({:preflight_blocked, step, exit_status, tail}) do
    status = if exit_status, do: " exit #{exit_status}", else: ""
    detail = if tail in [nil, ""], do: "", else: ": #{compact(tail)}"
    "blocked: preflight #{step}#{status}#{detail}"
  end

  def render({:before_run_retry, step, exit_status, failures, due_in_ms, blocked}) do
    status = if exit_status, do: " exit #{exit_status}", else: ""
    retry = if blocked, do: "retry blocked: #{humanize(blocked)}", else: "retry #{format_duration(due_in_ms)}"
    "preflight failure: #{step}#{status}, #{failures} failure(s); #{retry}"
  end

  def render({:paused, reason}) do
    case reason do
      reason when reason in [:operator_pause, :label_override] -> "operator"
      :global_pause -> "run paused"
      :github_budget_hold -> "GitHub budget hold; automatic retry"
      reason when reason in [:agent_pause_request, :input_required, :blocker_dependency] -> "cooperative: #{humanize(reason)}"
      :before_run_failure -> "preflight failure"
      :usage_limit_exhausted -> "provider limit"
      nil -> "unknown"
      other -> humanize(other)
    end
  end

  def render({:backends, backends}), do: Enum.map_join(backends, ", ", &render_backend/1)

  def render({:paused, reason, retry_reason}), do: "#{render({:paused, reason})}; #{render(retry_reason)}"

  defp render_backend({backend, {:held, reason}}), do: "#{backend} held: #{String.replace(to_string(reason), "_", " ")}"
  defp render_backend({backend, state}), do: "#{backend} #{state}"

  defp format_duration(milliseconds) when milliseconds < 60_000, do: "<1m"
  defp format_duration(milliseconds), do: "~#{div(milliseconds + 59_999, 60_000)}m"

  defp compact(error) do
    error
    |> String.replace(~r/\s+/, " ")
    |> String.trim()
    |> String.slice(0, 120)
  end

  defp humanize(reason) when is_atom(reason), do: reason |> Atom.to_string() |> humanize()
  defp humanize(reason) when is_binary(reason), do: reason |> String.replace("_", " ") |> String.replace("-", " ")
  defp humanize(reason), do: inspect(reason)
end
