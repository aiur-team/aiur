defmodule Aiur.LandingWatch.WorkerHandoff do
  @moduledoc false

  alias Aiur.AgentRunner.OverrideHandoff
  alias Aiur.{Config, ReviewPolicy, ReviewPolicyRuntime, TicketBranch}
  alias Aiur.LandingWatch.Journal

  @spec record(String.t(), term(), Path.t() | nil, String.t() | nil, keyword()) :: :ok | {:error, term()}
  def record(_identifier, %{"draft" => true}, _workspace, _host, _opts), do: :ok

  def record(identifier, %{"number" => number, "head" => %{"sha" => head}} = pr, workspace, host, opts) do
    with {:ok, settings} <- Keyword.get(opts, :policy_settings, &Config.settings/0).(),
         {:ok, %{mode: "off"}} <- ReviewPolicyRuntime.for_pull_request(settings.merge_policy, identifier, [], number) do
      repo = ReviewPolicy.resolve_repository(settings).tracker.github.repo
      reader = Keyword.get(opts, :override_handoff_head_reader, &OverrideHandoff.read_head/2)

      with ^identifier <- pr |> ReviewPolicy.ticket_ref(repo) |> TicketBranch.ticket_id(),
           {:ok, %{head_sha: ^head, upstream_sha: ^head}} <- reader.(workspace, host) do
        persist(repo, identifier, number, head, opts)
      else
        _ -> {:error, :worker_review_handoff_head_unverified}
      end
    else
      {:ok, %{mode: _}} -> :ok
      {:error, _} = error -> error
    end
  end

  def record(_identifier, _pr, _workspace, _host, _opts), do: :ok

  defp persist(repo, identifier, number, head, opts) do
    record = %{"repo" => String.downcase(repo), "ticket" => identifier, "written_at" => System.system_time(:second)}

    Journal.update(opts, fn state ->
      {:ok, Map.update(state, "#{number}:#{head}", %{"worker_review_handoff" => record}, &Map.put(&1, "worker_review_handoff", record))}
    end)
  end

  @spec verified?(map(), String.t(), keyword()) :: boolean()
  def verified?(%{review_policy: %{mode: "off"}, number: number, head: head, ticket: identifier}, repo, opts) when is_binary(identifier) and is_binary(repo) do
    with {:ok, state} <- Journal.state(opts),
         %{"ticket" => ^identifier, "repo" => observed} <- get_in(state, ["#{number}:#{head}", "worker_review_handoff"]) do
      observed == String.downcase(repo)
    else
      _ -> false
    end
  end

  def verified?(_pr, _repo, _opts), do: false
end
