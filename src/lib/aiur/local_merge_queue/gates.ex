defmodule Aiur.LocalMergeQueue.Gates do
  @moduledoc false

  alias Aiur.CI.LocalFlakeReport
  alias Aiur.LocalMergeQueue.{Deadline, Native, Policy}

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

    case hook(job, gate, log, opts) do
      verdict when verdict in [:passed, :failed] ->
        result = observation(pr, gate, job, attempt, verdict)
        attempts = attempts ++ [result]
        report = Jason.encode!(%{pr: pr.number, test: gate.identity, attempts: attempts})
        reply = Deadline.call(opts, fn -> Keyword.get(opts, :report_fun, &LocalFlakeReport.submit/2).(report, opts) end)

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

  defp hook(job, gate, log, opts) do
    case Deadline.timeout(opts, 1_800_000) do
      0 -> {:error, :local_merge_lane_deadline}
      timeout -> Keyword.get(opts, :hook_fun, &Native.hook(&1, &2, &3, &4, &5, timeout)).("check", job, gate.runner, gate.command, log)
    end
  end

  defp next({:ok, status}, verdict, attempt, log) do
    case Policy.retry(status, verdict, attempt) do
      :passed -> :ok
      :failed -> {:failed, log}
      result -> result
    end
  end

  defp next({:error, _} = error, _, _, _), do: error
  defp next(_, _, _, _), do: {:error, :invalid_local_gate_report}
end
