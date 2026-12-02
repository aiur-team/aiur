defmodule Aiur.LocalMergeQueue.Policy do
  @moduledoc false

  alias Aiur.Workspace.WipPreservation.Command

  @type limits :: %{lane_ms: pos_integer(), hold_ms: pos_integer(), admission_requests: pos_integer()}

  @spec limits() :: {:ok, limits()} | {:error, term()}
  def limits do
    with {:ok, [lane_ms, hold_ms, admission_requests]} <- numbers(["limits"]) do
      {:ok, %{lane_ms: lane_ms, hold_ms: hold_ms, admission_requests: admission_requests}}
    end
  end

  @spec ticket?(tuple()) :: boolean()
  def ticket?({:ok, _issue, state, paused, held}), do: allow?(["ticket", "linked", state, to_string(paused), to_string(held)])
  def ticket?({:ok, nil}), do: allow?(["ticket", "unlinked"])

  @spec observation?(map(), String.t()) :: boolean()
  def observation?(observation, target), do: allow?(["observation", observation.state, observation.base, target, to_string(observation.draft?)])

  @spec landing_facts?(map(), map()) :: boolean()
  def landing_facts?(pr, observation) do
    allow?(["landing-facts", to_string(pr.head == observation.head), to_string(pr.merge_queue), to_string(pr.required == [])])
  end

  @spec gate_plan([String.t()], map(), map()) :: {:ok, String.t() | nil, [{String.t(), map()}]} | :hold | {:error, term()}
  def gate_plan(labels, required, lanes) do
    lane_rows = Enum.flat_map(lanes, fn {lane, gates} -> ["lane:#{encode_lane(lane)}" | gate_rows(lane, gates)] end)
    args = ["gate-plan" | Enum.map(labels, &("label:" <> encode_lane(&1))) ++ gate_rows(nil, required) ++ lane_rows]

    case decide(args) do
      {:ok, "hold"} -> :hold
      {:ok, "lane:" <> result} -> decode_gate_plan(String.split(result, " "), required, lanes)
      error -> error
    end
  end

  defp decode_gate_plan([key | names], required, lanes) do
    with {:ok, lane} <- decode_lane(key) do
      gates = Map.merge(required, Map.get(lanes, lane, %{}))
      {:ok, lane, Enum.map(names, &{&1, Map.fetch!(gates, &1)})}
    end
  end

  defp gate_rows(lane, gates), do: Enum.map(Map.keys(gates), &"gate:#{encode_lane(lane)}:#{&1}")

  defp decode_lane(""), do: {:ok, nil}
  defp decode_lane(lane), do: Base.url_decode64(lane, padding: false)

  @spec retry(atom(), atom(), pos_integer()) :: :retry | :passed | :failed | {:error, term()}
  def retry(report, verdict, attempt) do
    case decide(["gate-result", to_string(report), to_string(verdict), to_string(attempt)]) do
      {:ok, "retry"} -> :retry
      {:ok, "ok"} -> :passed
      {:ok, "failed"} -> :failed
      _ -> {:error, :invalid_local_gate_report}
    end
  end

  @spec merge_order([{pos_integer(), String.t() | nil, integer()}], [String.t() | nil], integer()) :: {:ok, [pos_integer()]} | {:error, term()}
  def merge_order(entries, active, now) do
    rows = Enum.map(entries, fn {id, lane, retry_at} -> "entry:#{encode_lane(lane)}:#{id}:#{retry_at}" end)
    numbers(["merge-order", to_string(now) | active_rows(active) ++ rows])
  end

  @spec publish_order([{non_neg_integer(), String.t() | nil, integer()}], [String.t() | nil]) :: {:ok, [non_neg_integer()]} | {:error, term()}
  def publish_order(receipts, active) do
    rows = Enum.map(receipts, fn {id, lane, staged_at} -> "receipt:#{encode_lane(lane)}:#{id}:#{staged_at}" end)
    numbers(["publish-order" | active_rows(active) ++ rows])
  end

  defp active_rows(active), do: Enum.map(active, fn lane -> "active:#{encode_lane(lane)}" end)
  defp encode_lane(nil), do: ""
  defp encode_lane(lane), do: Base.url_encode64(lane, padding: false)

  defp allow?(args), do: decide(args) == {:ok, "allow"}

  defp numbers(args) do
    with {:ok, output} <- decide(args), do: {:ok, output |> String.split() |> Enum.map(&String.to_integer/1)}
  end

  defp decide(args) do
    executable = Application.app_dir(:aiur, "priv/local-merge-policy")

    case Command.run(executable, args, timeout_ms: 1_000, stderr_to_stdout: true) do
      {:ok, {output, 0}} -> {:ok, String.trim(output)}
      _ -> {:error, :local_merge_policy_unavailable}
    end
  end
end
