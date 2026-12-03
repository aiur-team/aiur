defmodule Aiur.GitHub.IssueCreation do
  @moduledoc false
  alias Aiur.GitHub.{Access, TicketIntake, WriteThrough}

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
      body = if source = opts[:source_url], do: proposal.body <> "\n\n[Originating ticket](#{source})", else: proposal.body
      attrs = reviewed_body(%{"title" => proposal.title, "body" => body, "labels" => proposal.labels}, reason)

      opts = Keyword.put_new(opts, :caller, "ticket_intake_create")
      {owner, repo} |> request(token, attrs, opts) |> finish()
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

    request.(%{
      method: :post,
      url: "#{Access.base_url()}/repos/#{owner}/#{repo}/issues",
      token: token,
      body: body,
      caller: Keyword.fetch!(opts, :caller)
    })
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
