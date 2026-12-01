defmodule Aiur.GitHub.TicketIntakeIssues do
  @moduledoc "Reads issue evidence already held by the daemon for ticket intake."

  alias Aiur.GitHub.{Access, OpenIssueSnapshot}
  alias Aiur.Project.{Context, Registry}

  @snapshot_max_age_ms 10 * 60_000
  @window_days 14

  @spec fetch(String.t(), keyword()) :: {:ok, [map()]} | {:error, :issue_corpus_unavailable}
  def fetch(repo, opts) do
    [owner, name] = String.split(repo, "/", parts: 2)
    snapshot = Context.with_project(Registry.project(repo), fn -> OpenIssueSnapshot.fetch_issue_rows(owner, name, @snapshot_max_age_ms) end)
    held = for {_key, row} <- Access.list_type(:issue, repo), do: row
    cutoff = opts |> Keyword.get_lazy(:now, &DateTime.utc_now/0) |> DateTime.add(-@window_days, :day)

    case snapshot do
      {:ok, rows, at} ->
        open = Enum.map(rows, &open_row(&1, repo))
        closed = Enum.filter(held, &recently_closed?(&1, cutoff))
        newer = Enum.filter(held, &(open?(&1) and observed_since?(&1, at))) ++ Enum.filter(closed, &observed_since?(&1, at))
        {:ok, Enum.uniq_by(newer ++ open ++ closed, & &1["number"])}

      :none when held == [] ->
        {:error, :issue_corpus_unavailable}

      :none ->
        {:ok, Enum.filter(held, &(open?(&1) or recently_closed?(&1, cutoff)))}
    end
  end

  # Include writes and webhook changes since the listing, whose observations
  # can arrive before the next poll. GitHub timestamps have second precision.
  defp observed_since?(%{"updated_at" => timestamp}, at) when is_binary(timestamp) do
    case DateTime.from_iso8601(timestamp) do
      {:ok, updated_at, _offset} -> DateTime.to_unix(updated_at) >= div(at, 1_000)
      _ -> false
    end
  end

  defp observed_since?(_issue, _at), do: false

  defp open_row(issue, repo) do
    %{
      "number" => String.to_integer(issue.identifier),
      "title" => issue.title,
      "body" => issue.description,
      "labels" => Enum.map(issue.labels, &%{"name" => &1}),
      "html_url" => "https://github.com/#{repo}/issues/#{issue.identifier}",
      "state" => "open"
    }
  end

  defp open?(%{"number" => number, "state" => "open"} = issue), do: is_integer(number) and not Map.has_key?(issue, "pull_request")
  defp open?(_issue), do: false

  defp recently_closed?(%{"number" => number, "state" => "closed", "closed_at" => timestamp} = issue, cutoff)
       when is_integer(number) and is_binary(timestamp) do
    with false <- Map.has_key?(issue, "pull_request"),
         {:ok, closed_at, _offset} <- DateTime.from_iso8601(timestamp) do
      not DateTime.before?(closed_at, cutoff)
    else
      _ -> false
    end
  end

  defp recently_closed?(_issue, _cutoff), do: false
end
