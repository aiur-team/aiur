defmodule Aiur.ReviewPolicyRuntime do
  @moduledoc false

  alias Aiur.{Project, ReviewPolicy, WorkflowEngine}

  @spec for_pull_request(map(), String.t() | nil, [String.t()], pos_integer()) :: {:ok, map()} | {:error, String.t()}
  def for_pull_request(%{review_policy: %{"mode" => _} = policy}, ticket, linked, number) do
    case runtime(%{op: "review_policy.resolve", policy: policy, ticket: ticket, linked: linked, number: number}) do
      {:ok, %{"mode" => mode, "source" => source, "basis" => basis}} when mode in ["required", "off"] ->
        {:ok, %{mode: mode, source: source, basis: basis}}

      _ ->
        {:error, "review policy evaluator unavailable"}
    end
  end

  def for_pull_request(_policy, _ticket, _linked, _number), do: {:ok, ReviewPolicy.effective(%{})}

  @spec refusals(map(), map(), map(), [String.t()]) :: [String.t()]
  def refusals(%{review_evidence: evidence, head: head, author_id: author, ticket: ticket} = pr, %{mode: mode}, opts, pending) do
    input =
      Map.merge(evidence, %{
        mode: mode,
        head: head,
        author: author,
        ticket: ticket,
        handoff: Map.get(opts, :worker_handoff_verified?) == true,
        queuedBranch: Map.get(pr, :merge_queue) == true,
        nativeReview: Map.get(pr, :native_review_required) == true,
        pending: pending
      })

    case runtime(%{op: "review_policy.refusals", input: input}) do
      {:ok, reasons} when is_list(reasons) -> reasons
      _ -> ["review policy evaluator unavailable"]
    end
  end

  def refusals(_pr, _policy, _opts, _pending), do: ["review policy evidence unavailable"]

  @spec landing_action(map()) :: {:ok, String.t()} | {:error, term()}
  def landing_action(input), do: runtime(%{op: "review_policy.landing", input: input})

  @spec exempt_class([map()], [String.t()]) :: {:ok, String.t() | nil} | {:error, term()}
  def exempt_class(files, enabled), do: runtime(%{op: "review_policy.classify", files: files, enabled: enabled})

  @doc "Give a standalone command one private session on the existing workflow host protocol."
  @spec with_policy_session(map(), (-> result)) :: result when result: var
  def with_policy_session(policy, fun) do
    if ReviewPolicy.configured?(policy) and is_nil(Process.get({__MODULE__, :session})) and
         GenServer.whereis(Project.via(WorkflowEngine)) == nil do
      with_local_session(fun)
    else
      fun.()
    end
  end

  defp with_local_session(fun) do
    case WorkflowEngine.start_policy_session() do
      {:ok, server} ->
        Process.put({__MODULE__, :session}, server)

        try do
          fun.()
        after
          Process.delete({__MODULE__, :session})
          GenServer.stop(server)
        end

      {:error, _} ->
        fun.()
    end
  end

  defp runtime(request) do
    server = Process.get({__MODULE__, :session}) || Project.via(WorkflowEngine)
    WorkflowEngine.review_policy(request, server)
  end
end
