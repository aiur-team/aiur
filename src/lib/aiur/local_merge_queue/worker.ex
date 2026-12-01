defmodule Aiur.LocalMergeQueue.Worker do
  @moduledoc false

  require Logger

  alias Aiur.GitHub.MergeTransport
  alias Aiur.LocalMergeQueue
  alias Aiur.LocalMergeQueue.{Admission, Deadline, Gates, Native, Publisher}

  @spec run(map(), map(), map(), Path.t(), keyword()) :: :hold | {:landed, pos_integer()} | {:failed, map()} | {:error, term()}
  def run(entry, plan, settings, root, opts) do
    with {:ok, pr} <- read(entry, settings, opts),
         true <- pr.base_sha == entry.base_oid,
         {:ok, ^plan} <- Deadline.call(opts, fn -> Admission.plan(pr, settings, opts) end),
         {:ok, token} <- Deadline.call(opts, fn -> MergeTransport.require_token(opts) end) do
      run_candidate(root, pr, entry, plan, settings, token, opts)
    else
      {:error, _} = error -> error
      _ -> :hold
    end
  end

  defp run_candidate(root, pr, entry, plan, settings, token, opts) do
    case Publisher.prior_candidate(root, pr, plan) do
      {job, candidate} ->
        # An earlier push may have landed even if this attempt is refused.
        deliver(job, candidate, pr, entry, plan, settings, opts)

      nil ->
        with {:ok, job} <- new_job(root) do
          result = run_job(job, pr, entry, plan, settings, token, opts)
          cleanup(job, result)
          result
        end
    end
  end

  defp run_job(job, pr, entry, plan, settings, token, opts) do
    identity = git_identity(job, pr, settings, opts)

    with {:ok, candidate} <- git(["prepare" | identity], token, opts),
         :ok <- Gates.run(pr, plan, job, opts) do
      deliver(job, candidate, pr, entry, plan, settings, opts)
    else
      {:failed, log} ->
        Logger.warning("Local merge queue held PR ##{pr.number} #{pr.head}: gate failed. Log: #{log}")
        {:failed, failure_key(entry, plan)}

      {:error, _} = error ->
        error
    end
  end

  defp deliver(job, candidate, pr, entry, plan, settings, opts) do
    with {:ok, current} <- Deadline.call(opts, fn -> Admission.settings(opts) end),
         true <- LocalMergeQueue.enabled?(current) and current.tracker.github.repo == settings.tracker.github.repo,
         {:ok, fresh} <- read(entry, current, opts),
         true <- fresh.base_sha == pr.base_sha and fresh.head == pr.head and fresh.base == pr.base,
         {:ok, ^plan} <- Deadline.call(opts, fn -> Admission.plan(fresh, current, opts) end),
         :ok <- Deadline.call(opts, fn -> Publisher.stage(job, candidate, pr, plan, settings) end),
         {:ok, fresh_token} <- Deadline.call(opts, fn -> MergeTransport.require_token(opts) end),
         {:ok, _} <- git(["land" | git_identity(job, pr, settings, opts)] ++ [candidate], fresh_token, opts) do
      {:landed, pr.number}
    else
      {:error, _} = error -> error
      _ -> :hold
    end
  end

  defp git_identity(job, pr, settings, opts), do: [job, remote(settings, opts), "refs/heads/#{pr.base}", to_string(pr.number), pr.base_sha, pr.head]

  @spec failure_key(map(), map()) :: map()
  def failure_key(entry, plan) do
    checksum = plan |> :erlang.term_to_binary() |> then(&:crypto.hash(:sha256, &1))
    %{number: entry.number, head: entry.head, base: entry.base_oid, plan: checksum}
  end

  defp new_job(root) do
    name = Base.url_encode64(:crypto.strong_rand_bytes(16), padding: false)
    job = Path.join(root, name)

    with :ok <- File.mkdir(job), :ok <- File.chmod(job, 0o700), do: {:ok, job}
  end

  defp cleanup(job, {:failed, _}) do
    File.rm_rf(Path.join(job, "checkout"))
    File.rm_rf(Path.join(job, "candidate.git"))
  end

  defp cleanup(job, {:error, :local_queue_push_not_applied}), do: File.rm_rf(job)

  defp cleanup(job, _) do
    if not File.regular?(Publisher.receipt(job)), do: File.rm_rf(job)
  end

  @spec remote(map(), keyword()) :: String.t()
  def remote(settings, opts), do: Keyword.get_lazy(opts, :remote, fn -> "https://github.com/#{settings.tracker.github.repo}.git" end)

  @spec git([String.t()], String.t(), keyword()) :: {:ok, String.t()} | {:error, term()}
  def git(args, token, opts) do
    case Deadline.timeout(opts, 120_000) do
      0 -> {:error, :local_merge_lane_deadline}
      timeout -> Keyword.get(opts, :git_fun, &Native.git(&1, &2, timeout)).(args, token)
    end
  end

  defp read(entry, settings, opts) do
    Deadline.call(opts, fn -> Keyword.get(opts, :admit_fun, &Admission.read/3).(entry, settings, opts) end)
  end
end
