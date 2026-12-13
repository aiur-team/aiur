defmodule Aiur.GitHub.TicketIntakeUpdate do
  @moduledoc false

  alias Aiur.GitHub.{Access, AgentMarker, Comments, Issues, TicketIntake, TicketIntakeRequest, WriteThrough}

  @spec update(TicketIntake.candidate(), TicketIntake.proposal(), keyword()) :: {:ok, map()} | {:error, term()}
  def update(%{repository: repository, number: number}, proposal, opts) do
    [owner, repo] = String.split(repository, "/", parts: 2)

    with {:ok, token} <- Access.require_token(opts) do
      context = %{
        repository: {owner, repo},
        full_name: repository,
        cache_opts: Keyword.take(opts, [:state_dir]),
        number: number,
        url: "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/#{number}",
        request: Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
        token: token
      }

      :global.trans({{__MODULE__, repository, number}, self()}, fn -> apply_update(context, proposal, opts[:source_url]) end)
    end
  end

  defp apply_update(context, proposal, source_url) do
    content = update_content(proposal, source_url)
    marker = marker(content)

    with {:ok, issue} <- fetch_issue(context),
         {:ok, comment} <- ensure_comment(context, notice(content, source_url), marker),
         {:ok, updated} <- append_section(context, issue, content, marker, comment["html_url"]) do
      {:ok, %{number: context.number, url: updated["html_url"], comment_url: comment["html_url"]}}
    end
  end

  defp notice(content, nil), do: content
  defp notice(content, _source_url), do: content <> "\n\n" <> AgentMarker.intake_notice()

  defp fetch_issue(context) do
    with {:ok, issue, _freshness} <-
           Issues.fetch_issue_raw_conditional(context.number,
             repository: context.repository,
             token: context.token,
             request_fun: context.request,
             revalidate: true,
             caller: "ticket_intake_update_read"
           ),
         false <- Map.has_key?(issue, "pull_request") do
      {:ok, issue}
    else
      true -> {:error, :invalid_ticket_target}
      {:error, _reason} = error -> error
    end
  end

  defp ensure_comment(context, content, marker) do
    url = context.url <> "/comments"

    with {:ok, comments} <- Comments.fetch_repo_comment_stream(context.request, context.token, url <> "?per_page=100", [], caller: "ticket_intake_update_comments") do
      case Enum.find(comments, &matching_comment?(&1, marker)) do
        nil -> write(context, :post, url, %{"body" => content <> "\n\n" <> marker}, 201, "ticket_intake_update_comment", &WriteThrough.issue_comment/2)
        comment -> {:ok, comment}
      end
    end
  end

  defp matching_comment?(%{"body" => body, "html_url" => url}, marker) when is_binary(body) and is_binary(url), do: String.ends_with?(body, marker)
  defp matching_comment?(_comment, _marker), do: false

  defp append_section(context, issue, content, marker, comment_url) when is_binary(comment_url) do
    prior = issue["body"] || ""

    if String.contains?(prior, marker) do
      {:ok, issue}
    else
      body = prior <> "\n\n## Ticket intake update\n\n" <> content <> "\n\n[Discussion](#{comment_url})\n\n" <> marker

      Access.with_issue_edit(context.full_name, context.number, body, context.cache_opts, fn ->
        write(context, :patch, context.url, %{"body" => body}, 200, "ticket_intake_update_body", &WriteThrough.issue/2)
      end)
    end
  end

  defp append_section(_context, _issue, _content, _marker, _comment_url), do: {:error, :outcome_unknown}

  defp write(context, method, url, body, status, caller, deposit) do
    case context.request.(%{method: method, url: url, token: context.token, body: body, caller: caller}) do
      {:ok, %{status: ^status, body: %{"html_url" => stored_url} = stored}} when is_binary(stored_url) ->
        deposit.(stored, repo: Enum.join(Tuple.to_list(context.repository), "/"))
        {:ok, stored}

      {:ok, %{status: ^status}} ->
        {:error, :outcome_unknown}

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, _reason} = error ->
        error
    end
  end

  defp update_content(proposal, nil), do: proposal.title <> "\n\n" <> TicketIntakeRequest.body_with_paths(proposal.body, proposal.paths)
  defp update_content(proposal, source_url), do: "[Originating ticket](#{source_url})\n\n" <> update_content(proposal, nil)

  defp marker(content), do: "<!-- aiur:ticket-intake-update " <> Base.encode16(:crypto.hash(:sha256, content), case: :lower) <> " -->"
end
