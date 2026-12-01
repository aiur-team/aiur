defmodule Aiur.LocalMergeQueue.Gates do
  @moduledoc false

  alias Aiur.CI.LocalFlakeReport
  alias Aiur.LocalMergeQueue.Native

  @spec run(map(), map(), Path.t(), keyword()) :: :ok | {:failed, String.t()} | {:error, term()}
  def run(pr, plan, job, opts) do
    Enum.reduce_while(plan.gates, :ok, fn {name, gate}, :ok ->
      key = if plan.lane, do: "local queue #{plan.lane} / #{name}", else: "local queue #{name}"
      inputs = {pr.base_sha, plan.runner, gate} |> :erlang.term_to_binary() |> then(&:crypto.hash(:sha256, &1)) |> Base.encode16(case: :lower)

      gate = %{name: name, command: gate["command"], runner: plan.runner, identity: key, inputs: inputs}

      case run_gate(pr, gate, job, [], opts) do
        :ok -> {:cont, :ok}
        result -> {:halt, result}
      end
    end)
  end

  defp run_gate(pr, gate, job, attempts, opts) do
    attempt = length(attempts) + 1
    log = Path.join(job, "#{gate.name}-#{attempt}.log")

    case Keyword.get(opts, :hook_fun, &Native.hook/5).("check", job, gate.runner, gate.command, log) do
      verdict when verdict in [:passed, :failed] ->
        result = observation(pr, gate, job, attempt, verdict)
        attempts = attempts ++ [result]
        report = Jason.encode!(%{pr: pr.number, test: gate.identity, attempts: attempts})
        reply = Keyword.get(opts, :report_fun, &LocalFlakeReport.submit/2).(report, opts)

        case next(reply, verdict, attempt, log) do
          :retry -> run_gate(pr, gate, job, attempts, opts)
          outcome -> outcome
        end

      {:error, _} = error ->
        error
    end
  end

  defp observation(pr, gate, job, attempt, verdict) do
    %{
      "head" => pr.head,
      "inputs" => gate.inputs,
      "run" => Path.basename(job),
      "attempt" => attempt,
      "verdict" => if(verdict == :passed, do: "success", else: "failure"),
      "executed" => true
    }
  end

  defp next({:ok, :retry}, :failed, attempt, _log) when attempt < 51, do: :retry
  defp next({:ok, status}, :passed, _attempt, _log) when status in [:passed, :suspected_flake], do: :ok
  defp next({:ok, _}, :failed, _attempt, log), do: {:failed, log}
  defp next({:error, _} = error, _, _, _), do: error
  defp next(_, _, _, _), do: {:error, :invalid_local_gate_report}
end
