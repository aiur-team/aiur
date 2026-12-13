defmodule Aiur.AgentRunner.OverlapPrompt do
  @moduledoc false

  alias Aiur.Issue
  alias Aiur.Project.Table

  @max_age_ms 600_000

  @doc false
  @spec fingerprint(map()) :: String.t()
  def fingerprint(issue) do
    title = Map.get(issue, :title) || ""
    body = String.slice(Map.get(issue, :description) || "", 0, 4_000)
    :sha256 |> :crypto.hash([title, <<0>>, body]) |> Base.encode16(case: :lower)
  end

  @doc "Returns the latest advisory evidence for the current project's worker."
  @spec render(Issue.t()) :: String.t()
  def render(%Issue{identifier: identifier}) do
    with {ticket, ""} when ticket > 0 <- Integer.parse(identifier || ""),
         table when not is_nil(table) <- Table.ref(__MODULE__),
         [{:snapshot, %{observed_at: at, matches: matches}}] <- :ets.lookup(table, :snapshot),
         true <- System.system_time(:millisecond) - at <= @max_age_ms do
      matches
      |> Enum.filter(&(ticket in &1["self"]["tickets"]))
      |> Enum.uniq_by(&{&1["other"]["repo"], &1["other"]["pr"], &1["other"]["branch"], &1["other"]["tickets"]})
      |> Enum.take(8)
      |> Enum.map(&evidence/1)
      |> case do
        [] -> ""
        rows -> "\n\n## Overlapping work\n\nUse this advisory evidence to coordinate with the listed tickets at your next checkpoint.\n\n" <> Enum.join(rows, "\n\n")
      end
    else
      _ -> ""
    end
  rescue
    ArgumentError -> ""
  end

  @spec evidence(map()) :: String.t()
  def evidence(%{"other" => other} = match) do
    evidence = %{
      repository: other["repo"],
      tickets: other["tickets"],
      pull_request: other["pr"],
      branch: other["branch"],
      changed_paths: Enum.take(other["paths"], 32),
      shared_paths: Enum.take(match["paths"], 12),
      shared_components: Enum.take(match["components"], 12),
      planned_paths: Enum.take(match["planned"], 12),
      strong_overlap: match["strong"]
    }

    ~s(<external-content source="github" author="overlap evidence">) <>
      (evidence |> Jason.encode!() |> escape()) <> "</external-content>"
  end

  defp escape(value), do: value |> String.replace("&", "&amp;") |> String.replace("<", "&lt;") |> String.replace(">", "&gt;")
end
