defmodule Aiur.TicketDetail.Workpad do
  @moduledoc "The bot-authored `## Agent Workpad` comment body, read through the shared GitHub resource store."

  alias Aiur.GitHub.{Access, Client, Config, ResourceFetch}
  alias Aiur.Tracker.AgentWorkpad

  @spec latest(Aiur.TrackerIdentity.t()) :: String.t() | nil
  def latest(%{owner: owner, repository: repository, identifier: identifier}) do
    key = Access.key_for_repo(:ticket_workpad, "#{owner}/#{repository}", identifier)

    case ResourceFetch.need(key, fn _opts -> fetch(identifier) end, freshness: {:max_age_ms, 60_000}, reason: "ticket detail workpad") do
      {:ok, body, _meta} when is_binary(body) -> body
      _unavailable -> nil
    end
  end

  defp fetch(identifier) do
    authors = [Config.bot_account(), Config.daemon_account()] |> Enum.reject(&is_nil/1) |> Enum.uniq_by(&String.downcase/1)

    with [_ | _] <- authors,
         {:ok, comments, _etag} <- Client.fetch_issue_comments_conditional(identifier, []) do
      {:ok, comments |> Enum.filter(&trusted_workpad_author?(&1, authors)) |> Enum.max_by(&(&1["updated_at"] || ""), fn -> %{} end) |> Map.get("body")}
    else
      {:error, _reason} = error -> error
      _unavailable -> {:ok, nil}
    end
  end

  @doc false
  @spec trusted_workpad_author?(map(), [String.t()]) :: boolean()
  def trusted_workpad_author?(comment, authors) do
    login = get_in(comment, ["user", "login"])
    is_binary(login) and String.downcase(login) in authors and AgentWorkpad.workpad?(comment["body"])
  end
end
