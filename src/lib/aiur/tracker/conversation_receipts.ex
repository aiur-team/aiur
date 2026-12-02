defmodule Aiur.Tracker.ConversationReceipts do
  @moduledoc false

  alias Aiur.{Issue, JsonStore, Project}

  @marker ~r/\A<!-- aiur:agent-conversation:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+:[A-Za-z0-9._:-]+ -->\z/

  @held_marker ~r/\A<!-- aiur:held-conversation:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+:held-[0-9a-f-]+ -->\z/

  @spec private?(Issue.t(), keyword()) :: boolean()
  def private?(issue, opts \\ []) do
    held_marker?(issue) and check(issue, opts)
  end

  @spec held_marker?(Issue.t()) :: boolean()
  def held_marker?(%Issue{description: body}) when is_binary(body), do: Regex.match?(@held_marker, first_line(body))
  def held_marker?(_issue), do: false

  @spec check(Issue.t(), keyword()) :: boolean()
  def check(issue, opts \\ [])

  def check(%Issue{id: id, url: url, description: body}, opts) when is_binary(body) and is_binary(url) do
    marker = first_line(body)

    with true <- Regex.match?(@marker, marker) or Regex.match?(@held_marker, marker),
         {:ok, path} <- path(marker, opts),
         {:ok, %{"ticket" => ^id, "url" => ^url} = receipt} <- JsonStore.read(path) do
      Regex.match?(@marker, marker) or receipt["phase"] in ["releasing", "released"]
    else
      _ -> false
    end
  end

  def check(_issue, _opts), do: false

  defp first_line(body), do: body |> String.split("\n", parts: 2) |> hd()

  @spec path(String.t(), keyword()) :: {:ok, Path.t()} | {:error, term()}
  def path(marker, opts) do
    with {:ok, dir} <- Keyword.get_lazy(opts, :receipt_dir, &Project.state_dir/0) do
      key = :crypto.hash(:sha256, marker) |> Base.encode16(case: :lower)
      {:ok, Path.join([dir, "agent-conversation-starts", key <> ".json"])}
    end
  end
end
