defmodule Aiur.GitHub.OperatorHolds.Notices do
  @moduledoc false

  alias Aiur.GitHub.{Access, AgentMarker, Comments, Config}
  alias Aiur.Instance.LeaderFence
  alias Aiur.Orchestrator.TicketTransition

  @caller "operator_hold_expiry"

  # The notice precedes deletion so a failed or indeterminate comment never
  # silently releases a hold. Each marker belongs to a single label generation.
  @spec reconcile(String.t(), map(), keyword()) :: {:ok, :wait | :release} | {:error, term()}
  def reconcile(id, hold, opts) do
    comments = Keyword.get(opts, :comments, &read_comments/1)

    with {:ok, author} <- author(opts),
         {:ok, comments} <- comments.(id) do
      reminder = notice(comments, hold, "remind", author)
      act(id, hold, reminder, comments, author, opts)
    end
  end

  defp act(_id, %{"action" => "remind"}, %{}, _comments, _author, _opts), do: {:ok, :wait}

  defp act(id, hold, nil, _comments, _author, opts) do
    write(id, hold, "remind", :wait, opts)
  end

  defp act(id, hold, reminder, comments, author, opts) do
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)

    with {:ok, posted_at, _} <- DateTime.from_iso8601(reminder["created_at"] || ""),
         {:ok, expires_at, _} <- DateTime.from_iso8601(hold["expires_at"]),
         true <- grace_elapsed?(posted_at, expires_at, now) do
      if notice(comments, hold, "expire", author), do: {:ok, :release}, else: write(id, hold, "expire", :release, opts)
    else
      _wait -> {:ok, :wait}
    end
  end

  defp grace_elapsed?(posted_at, expires_at, now) do
    DateTime.before?(posted_at, expires_at) or DateTime.diff(now, posted_at, :second) >= 60 * 60
  end

  defp write(id, hold, kind, result, opts) do
    write = Keyword.get(opts, :write_notice, &TicketTransition.write_comment(&1, &2, writer: :operator_hold_expiry))
    allowed = Keyword.get(opts, :leader, &LeaderFence.allowed?/0)
    body = text(hold, kind) <> "\n\n" <> marker(hold, kind)

    with true <- allowed.(),
         :ok <- write.(id, body) do
      {:ok, result}
    else
      false -> LeaderFence.error()
      {:error, _reason} = error -> error
    end
  end

  defp text(%{"label" => label, "expires_at" => expires_at, "action" => "expire"}, "remind"),
    do: "The `#{label}` hold reached its expiry at #{expires_at}. Aiur will release it in one hour. Remove and reapply the label to renew it for 24 hours."

  defp text(%{"label" => label, "expires_at" => expires_at}, "remind"),
    do: "The `#{label}` hold expires at #{expires_at}. Remove and reapply the label to renew it for 24 hours."

  defp text(%{"label" => label, "expires_at" => expires_at}, "expire"),
    do: "The `#{label}` hold expired at #{expires_at}. Aiur is releasing it."

  defp marker(%{"event_id" => event_id}, kind), do: "<!-- aiur:operator-hold:#{event_id}:#{kind} -->"

  defp notice(comments, hold, kind, author) do
    suffix = "\n\n" <> marker(hold, kind)
    Enum.find(comments, &posted_notice?(&1, suffix, author))
  end

  defp posted_notice?(%{"user" => %{"login" => login}, "body" => body}, suffix, author) when is_binary(login) and is_binary(body) do
    body = body |> String.trim_trailing() |> String.replace_suffix("\n\n" <> AgentMarker.marker(), "")
    String.downcase(login) == String.downcase(author) and String.ends_with?(body, suffix)
  end

  defp posted_notice?(_comment, _suffix, _author), do: false

  @spec author(keyword()) :: {:ok, String.t()} | {:error, term()}
  def author(opts) do
    case Keyword.get_lazy(opts, :daemon_account, &Config.daemon_account/0) do
      account when is_binary(account) -> {:ok, account}
      nil -> authenticated_pat_user()
    end
  end

  # PAT-only installations can omit github.bot_account. /user establishes
  # the write identity with the same primary credential used for issue comments.
  defp authenticated_pat_user do
    with {:ok, token} <- Access.require_token() do
      key = {__MODULE__, :pat_user}
      digest = :crypto.hash(:sha256, token)

      case Process.get(key) do
        {^digest, login} -> {:ok, login}
        _uncached -> fetch_pat_user(key, digest, token)
      end
    end
  end

  defp fetch_pat_user(key, digest, token) do
    request = fn req -> Access.default_request_fun(Map.put(req, :github_intent, :label_applier)) end

    case Access.fetch_json_map(request, token, Access.base_url() <> "/user", caller: @caller) do
      {:ok, %{"login" => login}} when is_binary(login) and login != "" ->
        Process.put(key, {digest, login})
        {:ok, login}

      _unavailable ->
        {:error, :operator_hold_notice_author_unavailable}
    end
  end

  defp read_comments(id) do
    request = fn req -> Access.default_request_fun(Map.put(req, :caller, @caller)) end

    with {:ok, comments, _etag} <- Comments.fetch_issue_comments_conditional(id, request_fun: request) do
      {:ok, comments}
    end
  end
end
