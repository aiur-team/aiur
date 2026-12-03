defmodule Aiur.Orchestrator.OperatorHolds.Notices do
  @moduledoc false

  alias Aiur.Instance.LeaderFence
  alias Aiur.Orchestrator.TicketTransition

  # The notice precedes deletion so a failed or indeterminate comment never
  # silently releases a hold. Each marker belongs to a single label generation.
  @spec reconcile(String.t(), map(), keyword()) :: {:ok, :wait | :release} | {:error, term()}
  def reconcile(id, hold, opts) do
    comments = Keyword.fetch!(opts, :comments)

    with {:ok, author} <- Keyword.fetch!(opts, :author).(),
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
    String.downcase(login) == String.downcase(author) and String.ends_with?(body, suffix)
  end

  defp posted_notice?(_comment, _suffix, _author), do: false
end
