defmodule Aiur.OverlapReviewer.TicketCorpus do
  @moduledoc "Finds matching open and recently closed issues across the gateway's repositories."

  alias Aiur.GitHub.RecentlyClosedIssues
  alias Aiur.Instance.Identity
  alias Aiur.OverlapReviewer.{LiveCapture, LiveIndex, Matcher}
  alias Aiur.Project.Registry
  alias Aiur.SecretRedactor

  @work_labels ~w(in-progress rework ci-wait human-review merging)

  @spec find(map(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def find(proposal, opts \\ []) do
    now = System.system_time(:millisecond)
    live = opts |> Keyword.get_lazy(:live_rows, &live_rows/0) |> Enum.filter(&LiveIndex.current_row?(&1, now))
    projects = Keyword.get_lazy(opts, :projects, &Registry.project_ids/0)
    repositories = Enum.uniq([proposal.repository | projects ++ Enum.map(live, & &1["repo"])])

    with {:ok, rows} <- read_repositories(repositories, opts),
         {:ok, live_evidence} <- live_matches(proposal, live, opts) do
      text = text_matches(proposal, rows)
      evidence = Map.merge(live_evidence, text, fn _key, live_hit, text_hit -> Map.merge(live_hit, text_hit) end)
      {:ok, for({key, row} <- rows, hit = Map.get(evidence, key), do: describe(row, key, hit, live))}
    end
  end

  defp live_rows do
    machine = Identity.current()

    (LiveIndex.current_rows() ++ LiveIndex.other_rows())
    |> Enum.map(&Map.put_new(&1, "machine", machine))
  end

  defp read_repositories(repositories, opts) do
    read = Keyword.get(opts, :read_issues, &read_issues/2)

    Enum.reduce_while(repositories, {:ok, %{}}, fn repo, {:ok, acc} ->
      case read.(repo, opts) do
        {:ok, rows} ->
          keyed = Map.new(rows, &{{repo, &1["number"]}, &1})
          {:cont, {:ok, Map.merge(acc, keyed)}}

        {:error, reason} ->
          {:halt, {:error, {:repository_unavailable, repo, reason}}}
      end
    end)
  end

  defp read_issues(repo, opts) do
    [owner, name] = String.split(repo, "/", parts: 2)

    with {:ok, open} <- RecentlyClosedIssues.fetch_open({owner, name}, opts),
         {:ok, closed} <- RecentlyClosedIssues.fetch({owner, name}, opts) do
      {:ok, open ++ closed}
    end
  end

  defp live_matches(_proposal, [], _opts), do: {:ok, %{}}

  defp live_matches(proposal, live, opts) do
    now = System.system_time(:millisecond)
    manifest = Keyword.get_lazy(opts, :manifest, fn -> LiveCapture.manifest(proposal.repository) end)
    match = Keyword.get(opts, :match_live, &LiveIndex.match/4)

    case match.([subject(proposal, now)], live, manifest, now) do
      {:ok, %{"matches" => matches}} -> {:ok, live_evidence(matches)}
      :unavailable -> {:error, :live_overlap_unavailable}
    end
  end

  defp subject(proposal, now) do
    doc = Matcher.creation_document(0, proposal.title, proposal.body)

    %{
      repo: proposal.repository,
      branch: "",
      head: "",
      tickets: [-1],
      running: [],
      title_terms: Enum.sort(doc.title_terms),
      planned_paths: Enum.sort(doc.files),
      paths: proposal.paths,
      observed_at: now
    }
  end

  defp live_evidence(matches) do
    for %{"other" => other} = match <- matches,
        number <- other["tickets"],
        into: %{},
        do: {{other["repo"], number}, %{live_paths: match["paths"], planned_paths: match["planned"], components: match["components"]}}
  end

  defp text_matches(proposal, rows) do
    documents =
      for {{repo, number} = key, %{"title" => title} = row} <- rows, is_integer(number) and is_binary(repo) do
        number
        |> Matcher.creation_document(title, row["body"])
        |> Map.put(:key, key)
      end

    proposal.title
    |> Matcher.find(proposal.body, proposal.paths, documents)
    |> Map.new(fn {document, evidence} -> {document.key, evidence} end)
  end

  defp describe(row, {repo, number}, evidence, live) do
    branches = live |> Enum.filter(&(&1["repo"] == repo and number in &1["tickets"])) |> Enum.sort_by(& &1["observed_at"], :desc)
    worker = Enum.find(branches, &(number in &1["running"]))
    labels = Enum.sort(for %{"name" => label} <- row["labels"] || [], is_binary(label), do: label)

    %{
      repository: repo,
      number: number,
      title: SecretRedactor.redact(row["title"] || ""),
      url: row["html_url"],
      labels: labels,
      state: row["state"],
      in_work: row["state"] == "open" and (not is_nil(worker) or Enum.any?(labels, &work_label?/1)),
      machine: worker && worker["machine"],
      pr: Enum.find_value(branches, & &1["pr"]),
      evidence: evidence
    }
  end

  defp work_label?(label), do: Enum.any?(@work_labels, &String.ends_with?(label, ":" <> &1))
end
