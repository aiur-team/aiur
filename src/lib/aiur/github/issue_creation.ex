defmodule Aiur.GitHub.IssueCreation do
  @moduledoc false

  require Logger

  alias Aiur.GitHub.{Access, Config, Issues, TicketIntake, TicketIntakeRequest, WriteThrough}
  alias Aiur.Signal
  alias Aiur.Tracker.{QueueProvenance, StateTransitions}

  @spec create(map(), keyword()) :: {:ok, map()} | {:error, term()}
  def create(%{title: title, body: body, labels: labels}, opts) when is_binary(title) and is_binary(body) and is_list(labels) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      body = %{"title" => title, "body" => body, "labels" => labels}
      opts = Keyword.put_new(opts, :caller, "experiment_analysis_create")
      {owner, repo} |> post(token, body, opts) |> finish()
    end
  end

  def create(_attrs, _opts), do: {:error, :invalid_issue}

  @doc false
  @spec post_reviewed(TicketIntake.proposal(), String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def post_reviewed(proposal, reason, opts) do
    [owner, repo] = String.split(proposal.repository, "/", parts: 2)

    with {:ok, token} <- Access.require_token(opts) do
      body = TicketIntakeRequest.body_with_paths(proposal.body, proposal.paths)
      body = if source = opts[:source_url], do: body <> "\n\n[Originating ticket](#{source})", else: body
      attrs = reviewed_body(%{"title" => proposal.title, "body" => body, "labels" => proposal.labels}, reason)

      opts = Keyword.put_new(opts, :caller, "ticket_intake_create")
      response = request({owner, repo}, token, attrs, opts)
      queue_evidence = record_intake_queue(response, opts)
      finish_reviewed(response, queue_evidence)
    end
  end

  defp record_intake_queue({:ok, %{status: 201, body: %{"number" => number, "labels" => labels}}}, opts)
       when is_integer(number) and number > 0 and is_list(labels) do
    record = Keyword.get(opts, :record_queue_write, &QueueProvenance.record/2)

    case opts[:intake_queue_label] do
      nil ->
        :ok

      label ->
        if Enum.any?(labels, &match?(%{"name" => ^label}, &1)), do: record.(Integer.to_string(number), label), else: {:error, :todo_label_missing}
    end
  end

  defp record_intake_queue(_response, opts), do: if(opts[:intake_queue_label], do: {:error, :queue_write_unverified}, else: :ok)

  defp finish_reviewed(response, :ok), do: finish(response)

  defp finish_reviewed(response, {:error, reason}) do
    with {:ok, issue} <- finish(response) do
      Logger.warning("Could not record ticket intake queue evidence for ##{issue["number"]}: #{inspect(reason)}")
      {:ok, Map.put(issue, "warning", "Created issue but could not confirm its dispatch authorization")}
    end
  end

  @spec post({String.t(), String.t()}, String.t(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def post({owner, repo} = target, token, body, opts) do
    proposal = %{repository: String.downcase("#{owner}/#{repo}"), title: body["title"], body: body["body"] || "", labels: body["labels"] || [], paths: []}

    TicketIntake.with_create_lock(proposal, fn ->
      with {:ok, reason} <- TicketIntake.automatic_reason(proposal, Keyword.put(opts, :token, token)) do
        request(target, token, public_body(body, reason, opts), opts)
      end
    end)
  end

  defp public_body(body, reason, opts) do
    if Keyword.get(opts, :publish_review, true), do: reviewed_body(body, reason), else: body
  end

  defp reviewed_body(attrs, reason), do: Map.update(attrs, "body", reason, &((&1 || "") <> "\n\n## Creation review\n\n" <> reason))

  defp request({owner, repo}, token, body, opts) do
    request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

    with :ok <- admit_initial_labels(body["labels"] || [], opts) do
      request.(%{
        method: :post,
        url: "#{Access.base_url()}/repos/#{owner}/#{repo}/issues",
        token: token,
        body: body,
        caller: Keyword.fetch!(opts, :caller)
      })
    end
  end

  defp admit_initial_labels(labels, opts) do
    prefixes = Config.lifecycle_label_prefixes(opts[:intake_prefix] || Config.label_prefix())

    states = for label <- labels, prefix <- prefixes, state <- Issues.extract_state_labels([label], prefix), do: state

    case states do
      [] -> :ok
      [state] -> admit_initial_state(state)
      states -> admit_initial_state(states)
    end
  end

  defp admit_initial_state(state) do
    if StateTransitions.allowed?(:none, state, :issue_creation) do
      :ok
    else
      Signal.alert("system.initial_state_refused",
        message: "Issue creation refused for lifecycle labels #{inspect(state)}.",
        reason: "Initial state absent from the lifecycle table",
        needs_attention: true,
        severity: "warning"
      )

      {:error, {:illegal_ticket_transition, {:none, state, :issue_creation}}}
    end
  end

  defp finish({:ok, %{status: 201, body: %{"number" => number, "html_url" => url} = issue}}) when is_integer(number) and number > 0 and is_binary(url) do
    WriteThrough.issue(issue)
    {:ok, %{"number" => number, "url" => url}}
  end

  # An accepted write without identity is ambiguous; the caller must reconcile the nonce before retrying.
  defp finish({:ok, %{status: status}}) when status in [200, 201, 202], do: {:error, :outcome_unknown}
  defp finish({:ok, response}), do: {:error, Access.github_status_error(response)}
  defp finish({:error, _reason} = error), do: error
end
