defmodule Aiur.CI.LocalFlakeReport do
  @moduledoc "Accepts exact-head results from a repository's trusted local CI runner."

  alias Aiur.CI.FlakePolicy
  alias Aiur.Config
  alias Aiur.GitHub.CIRecovery
  alias Aiur.LandingWatch.{FlakeRecorder, Journal}

  @max_bytes 32_768
  @sha ~r/\A[0-9a-f]{40}\z/
  @identifier ~r/\A[^\x00-\x1f\x7f<>]+\z/u

  @spec print(String.t()) :: :ok
  def print(encoded) do
    with {:ok, json} <- Base.decode64(encoded),
         {:ok, verdict} <- submit(json) do
      IO.puts(Jason.encode!(%{verdict: verdict}))
    else
      {:error, reason} ->
        IO.puts("__AIUR_CONTROL_ERROR__:CI report refused: #{inspect(reason)}")
        IO.puts("__AIUR_CONTROL_EXIT__:1")

      :error ->
        IO.puts("__AIUR_CONTROL_ERROR__:CI report was not valid base64")
        IO.puts("__AIUR_CONTROL_EXIT__:1")
    end
  end

  @spec submit(binary(), keyword()) :: {:ok, atom()} | {:error, term()}
  def submit(json, opts \\ [])

  def submit(json, opts) when byte_size(json) <= @max_bytes do
    with {:ok, report} <- Jason.decode(json),
         {:ok, pr, identity, attempts} <- validate(report),
         %{"head" => head} = latest <- List.last(attempts),
         {:ok, %{"state" => "open", "head" => %{"sha" => ^head}}} <- fetch_pr(pr, opts) do
      dispatch(Map.get(report, "repair_issue"), pr, identity, attempts, latest, opts)
    else
      {:ok, _stale_or_closed} -> {:error, :pr_head_changed_or_closed}
      {:error, _} = error -> error
    end
  end

  def submit(_, _), do: {:error, :report_too_large}

  defp validate(%{"pr" => pr, "test" => identity, "attempts" => attempts})
       when is_integer(pr) and pr > 0 and is_list(attempts) and length(attempts) in 1..51 do
    if identifier?(identity, 512) and Enum.all?(attempts, &valid_attempt?/1),
      do: {:ok, pr, identity, attempts},
      else: {:error, :invalid_ci_report}
  end

  defp validate(_), do: {:error, :invalid_ci_report}

  defp valid_attempt?(%{"head" => head, "inputs" => inputs, "run" => run, "attempt" => attempt, "verdict" => verdict, "executed" => true})
       when is_binary(head) and is_integer(attempt) and attempt in 1..51 and verdict in ["success", "failure"],
       do: Regex.match?(@sha, head) and identifier?(inputs, 256) and identifier?(run, 256)

  defp valid_attempt?(_), do: false

  defp identifier?(value, limit), do: is_binary(value) and byte_size(value) <= limit and Regex.match?(@identifier, value)

  defp fetch_pr(pr, opts) do
    case CIRecovery.observe(pr, opts) do
      {:ok, %{"state" => "OPEN", "headRefOid" => head}} -> {:ok, %{"state" => "open", "head" => %{"sha" => head}}}
      {:ok, _closed} -> {:ok, nil}
      {:error, _} = error -> error
    end
  end

  defp dispatch(nil, _pr, identity, attempts, %{"verdict" => "success"} = passed, opts) do
    failed = Enum.at(attempts, -2)

    if failed && recovery_enabled?(opts) && FlakePolicy.suspected?(failed, passed) do
      with :ok <- FlakeRecorder.record_suspected(identity, failed, passed, nil, opts), do: {:ok, :suspected_flake}
    else
      {:ok, :passed}
    end
  end

  defp dispatch(nil, _pr, _identity, _attempts, %{"verdict" => "failure", "attempt" => attempt}, opts) do
    limit = Keyword.get_lazy(opts, :ci_recovery_max_per_head, fn -> Config.settings!().agent.ci_recovery_max_per_head end)
    if recovery_enabled?(opts) and FlakePolicy.retry?(attempt - 1, limit), do: {:ok, :retry}, else: {:ok, :failed}
  end

  defp dispatch(issue, pr, identity, attempts, latest, opts) when is_integer(issue) and issue > 0 do
    required = Keyword.get_lazy(opts, :flake_repair_passes, fn -> Config.settings!().agent.flake_repair_passes end)

    with {:ok, state} <- Journal.state(opts),
         %{"issue" => ^issue} <- get_in(state, ["suspected_flakes", identity]),
         true <- FlakePolicy.repair_verified?(required, attempts),
         :ok <- Journal.record_flake_repair(issue, pr, identity, latest, required, opts) do
      {:ok, :repair_verified}
    else
      {:error, _} = error -> error
      _ -> {:error, :unverified_flake_repair}
    end
  end

  defp dispatch(_, _, _, _, _, _), do: {:error, :invalid_repair_issue}

  defp recovery_enabled?(opts), do: Keyword.get_lazy(opts, :ci_recovery_enabled, &Config.ci_recovery_enabled?/0)
end
