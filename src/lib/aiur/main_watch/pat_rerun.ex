defmodule Aiur.MainWatch.PatRerun do
  @moduledoc false
  alias Aiur.GitHub.Access

  @topic "system.github.actions_write_unavailable"
  @retry_ms :timer.minutes(15)
  @denied {:error, :actions_write_unavailable}

  @spec gate(map(), map(), integer()) :: map()
  def gate(%{actions_write: true} = result, %{pat_rerun_retry_at: retry_at}, now) when is_integer(retry_at) and now < retry_at do
    if Access.app_configured?(), do: result, else: %{result | actions_write: :pat_denied}
  end

  def gate(result, _data, _now), do: result

  @spec record(map(), map(), integer()) :: map()
  def record(data, %{actions_write: true} = result, now) do
    outcomes = [result.canary_outcome | Enum.flat_map(result.flake_events, fn {_, %{outcome: outcomes}} -> Enum.map(outcomes, &elem(&1, 1)) end)]
    previous = Map.get(data, :pat_rerun_retry_at)

    cond do
      @denied in outcomes -> denied(data, previous, now)
      previous && :ok in outcomes -> recovered(data, previous)
      true -> data
    end
  end

  def record(data, _result, _now), do: data

  @spec denied?(term()) :: boolean()
  def denied?(outcomes) when is_list(outcomes), do: Enum.any?(outcomes, &match?({_, @denied}, &1))
  def denied?(outcome), do: outcome == @denied

  @spec attention?(String.t()) :: boolean()
  def attention?(topic), do: topic == @topic

  defp denied(data, previous, now) do
    retry_at = now + @retry_ms
    data = Map.put(data, :pat_rerun_retry_at, retry_at)

    if previous do
      data
    else
      alert = %{message: "GitHub refused an Actions rerun. Grant Actions read and write on the repository to the configured PAT.", retry_at: retry_at}
      %{data | pending: data.pending ++ [{@topic, alert}]}
    end
  end

  defp recovered(data, previous) do
    alert = %{message: "GitHub accepted an Actions rerun with the configured credential.", retry_at: previous}
    data |> Map.delete(:pat_rerun_retry_at) |> Map.update!(:pending, &(&1 ++ [{@topic <> ".resolved", alert}]))
  end
end
