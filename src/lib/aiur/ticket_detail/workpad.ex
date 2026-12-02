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
    with bot when is_binary(bot) <- Config.bot_account(),
         {:ok, comments, _etag} <- Client.fetch_issue_comments_conditional(identifier, []) do
      {:ok, comments |> Enum.filter(&bot_workpad?(&1, bot)) |> Enum.max_by(&(&1["updated_at"] || ""), fn -> %{} end) |> Map.get("body")}
    else
      {:error, _reason} = error -> error
      _unavailable -> {:ok, nil}
    end
  end

  defp bot_workpad?(comment, bot) do
    login = get_in(comment, ["user", "login"])
    is_binary(login) and String.downcase(login) == String.downcase(bot) and AgentWorkpad.workpad?(comment["body"])
  end
end
