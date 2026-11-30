defmodule Aiur.Tracker.ConversationReceipts do
  @moduledoc false

  alias Aiur.{Issue, JsonStore, Project}

  @marker ~r/\A<!-- aiur:agent-conversation:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+:[A-Za-z0-9._:-]+ -->\z/

  @spec check(Issue.t()) :: boolean()
  def check(%Issue{id: id, url: url, description: body}) when is_binary(body) and is_binary(url) do
    marker = body |> String.split("\n", parts: 2) |> hd()

    with true <- Regex.match?(@marker, marker),
         {:ok, path} <- path(marker, []),
         {:ok, %{"ticket" => ^id, "url" => ^url}} <- JsonStore.read(path) do
      true
    else
      _ -> false
    end
  end

  def check(_issue), do: false

  @spec path(String.t(), keyword()) :: {:ok, Path.t()} | {:error, term()}
  def path(marker, opts) do
    with {:ok, dir} <- Keyword.get_lazy(opts, :receipt_dir, &Project.state_dir/0) do
      key = :crypto.hash(:sha256, marker) |> Base.encode16(case: :lower)
      {:ok, Path.join([dir, "agent-conversation-starts", key <> ".json"])}
    end
  end
end
