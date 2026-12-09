defmodule Aiur.LocalMergeQueue.Publisher do
  @moduledoc false

  require Logger

  alias Aiur.Fs
  alias Aiur.Gateway.Placement
  alias Aiur.GitHub.MergeTransport
  alias Aiur.LocalMergeQueue.{Native, Policy, Worker}

  @spec receipt(Path.t()) :: Path.t()
  def receipt(job), do: Path.join(job, "publish.json")

  @spec stage(Path.t(), String.t(), map(), map(), map()) :: :ok | {:error, term()}
  def stage(_job, _commit, _pr, %{publish: nil}, _settings), do: :ok

  def stage(job, commit, pr, plan, settings) do
    if File.regular?(receipt(job)), do: :ok, else: stage_new(job, commit, pr, plan, settings)
  end

  defp stage_new(job, commit, pr, plan, settings) do
    record = %{
      repo: settings.tracker.github.repo,
      branch: pr.base,
      base: pr.base_sha,
      staged_at: System.system_time(:microsecond),
      pr: pr.number,
      input: input_digest(pr, plan),
      commit: commit,
      lane: plan.lane,
      runner: plan.runner,
      command: plan.publish,
      requires: plan.requirements
    }

    Fs.atomic_write(receipt(job), Jason.encode!(record), fsync: true, mode: 0o600)
  end

  @spec pending(Path.t()) :: [Path.t()]
  def pending(root), do: Path.wildcard(Path.join([root, "*", "publish.json"]))

  @spec prior_candidate(Path.t(), map(), map()) :: {Path.t(), String.t()} | nil
  def prior_candidate(_root, _pr, %{publish: nil}), do: nil

  def prior_candidate(root, pr, plan) do
    input = input_digest(pr, plan)

    Enum.find_value(pending(root), fn path ->
      case read(path) do
        {:ok, %{"input" => ^input, "commit" => commit}} when is_binary(commit) -> {Path.dirname(path), commit}
        _ -> nil
      end
    end)
  end

  defp input_digest(pr, plan) do
    {pr.number, pr.head, pr.base_sha, plan}
    |> :erlang.term_to_binary()
    |> then(&:crypto.hash(:sha256, &1))
    |> Base.encode16(case: :lower)
  end

  @spec drain([Path.t()], map(), [String.t() | nil], keyword()) :: :ok | {:error, term()}
  def drain(receipts, settings, active_lanes, opts) do
    records =
      for path <- receipts,
          {:ok, %{"lane" => lane, "staged_at" => staged_at} = record} <- [read(path)],
          is_nil(lane) or is_binary(lane),
          is_integer(staged_at),
          do: {path, record}

    indexed = records |> Enum.with_index() |> Map.new(fn {record, id} -> {id, record} end)
    rows = Enum.map(indexed, fn {id, {_path, record}} -> {id, record["lane"], record["staged_at"]} end)

    with {:ok, ids} <- Policy.publish_order(rows, active_lanes) do
      Enum.each(ids, fn id ->
        {path, record} = Map.fetch!(indexed, id)
        publish(Path.dirname(path), record, settings, opts)
      end)
    end
  end

  defp read(path) do
    with {:ok, json} <- File.read(path), do: Jason.decode(json)
  end

  defp publish(job, record, settings, opts) do
    queue = settings.merge_policy.local_queue
    issue = %{labels: Enum.map(record["requires"], &("requires:" <> &1))}

    with true <- current_hook?(record, settings, queue),
         :unchanged <- Keyword.get(opts, :placement_fun, &Placement.check/2).(issue, opts),
         {:ok, token} <- MergeTransport.require_token(opts) do
      args = ["landed", job, Worker.remote(settings, opts), "refs/heads/#{record["branch"]}", record["base"], record["commit"]]

      case Worker.git(args, token, opts) do
        {:ok, _} -> deliver(job, record, opts)
        {:error, :candidate_not_landed} -> remove(job)
        _ -> :retry
      end
    else
      _ -> :retry
    end
  end

  defp current_hook?(record, settings, queue) do
    record["repo"] == settings.tracker.github.repo and record["branch"] == settings.tracker.base_branch and
      record["runner"] == queue["runner"] and record["command"] == queue["publish"]
  end

  defp deliver(job, record, opts) do
    log = Path.join(job, "publish.log")

    case Keyword.get(opts, :hook_fun, &Native.hook/5).("publish", job, record["runner"], record["command"], log) do
      :passed ->
        remove(job)

      result ->
        Logger.warning("Local merge queue publish for PR ##{record["pr"]} at #{record["commit"]} will retry: #{inspect(result)}. Log: #{log}")
        :retry
    end
  end

  defp remove(job) do
    case File.rm_rf(job) do
      {:ok, _} -> :ok
      {:error, _, _} -> :retry
    end
  end
end
