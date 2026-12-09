defmodule Aiur.AgentRunner.DecisionStoreHandoffRetry do
  @moduledoc false

  require Logger
  import Bitwise, only: [<<<: 2]

  @base_delay_ms 1_000
  @max_delay_ms 60_000

  @doc false
  @spec run(String.t(), (-> term()), keyword()) :: term()
  def run(identifier, operation, opts \\ []) when is_function(operation, 0) do
    retry(identifier, operation, opts, 0)
  end

  @doc false
  @spec backoff_ms(non_neg_integer()) :: pos_integer()
  def backoff_ms(attempt) when is_integer(attempt) and attempt >= 0 do
    min(@base_delay_ms <<< min(attempt, 6), @max_delay_ms)
  end

  @doc false
  @spec unavailable?(term()) :: boolean()
  def unavailable?(:store_read_only), do: true
  def unavailable?(:store_unavailable), do: true
  def unavailable?({:store_unavailable, _health}), do: true
  def unavailable?(_reason), do: false

  defp retry(identifier, operation, opts, attempt) do
    case operation.() do
      {:error, reason} = error ->
        if unavailable?(reason) do
          delay = backoff_ms(attempt)
          Logger.warning("DecisionStore unavailable for worker handoff ticket=#{identifier}; handoff is not committed and will retry in #{delay}ms: #{inspect(reason)}")
          Keyword.get(opts, :sleep_fun, &Process.sleep/1).(delay)
          retry(identifier, operation, opts, attempt + 1)
        else
          error
        end

      result ->
        result
    end
  end
end
