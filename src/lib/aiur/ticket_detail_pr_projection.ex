defmodule Aiur.TicketDetail.PRProjection do
  @moduledoc false

  @spec primary(map(), [map()]) :: map() | nil
  def primary(snapshot, merges) do
    case current_primary(snapshot) do
      nil -> merges |> List.last() |> merged_pr()
      current -> current
    end
  end

  defp current_primary(%{destinations: %{primary_pull_request: %{number: number, url: url, state: state, draft?: draft}}}) do
    %{"number" => number, "url" => url, "state" => state, "draft" => draft, "ci" => %{"state" => "unknown", "failing" => []}}
  end

  defp current_primary(_snapshot), do: nil

  defp merged_pr(nil), do: nil

  defp merged_pr(merge) do
    %{
      "number" => merge.number,
      "url" => merge.url,
      "state" => "merged",
      "draft" => false,
      "head_sha" => merge.head_sha,
      "merged_at" => iso(merge.merged_at),
      "merge_commit_sha" => merge.merge_commit_sha,
      "ci" => %{"state" => "unknown", "failing" => []}
    }
  end

  defp iso(%DateTime{} = date), do: DateTime.to_iso8601(date)
  defp iso(_date), do: nil
end
