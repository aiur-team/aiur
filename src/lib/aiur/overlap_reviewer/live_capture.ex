defmodule Aiur.OverlapReviewer.LiveCapture do
  @moduledoc false

  alias Aiur.{Config, Git, Orchestrator, Project, RepoBase, SecretRedactor, TicketBranch, Workflow}
  alias Aiur.GitHub.{Access, Client, OpenIssueSnapshot, Tracker}
  alias Aiur.OverlapReviewer.{Corpus, LiveGitPaths, Matcher}
  alias Aiur.RepoBase.Clone

  @max_age_ms 600_000
  @path_refresh_limit 8
  @changed_path_limit 300

  @spec read(map(), integer()) :: {[map()], [map()], map(), map(), [map()]}
  def read(cache, now) do
    with "github" <- Config.tracker_kind(),
         {:ok, {owner, name}} <- Access.parse_repo(),
         {:ok, pulls} <- Client.fetch_open_pull_request_listing_stored([], {:max_age_ms, 60_000}, "overlap_review") do
      repo = String.downcase("#{owner}/#{name}")
      issues = issues(owner, name)
      running = running()
      prs = Enum.flat_map(pulls, &pull_row(&1, repo))
      {remote, token} = git_source()
      candidates = prs ++ ticket_branches(repo, Map.keys(issues) ++ Map.keys(running), prs, remote, token)
      git_dir = Path.join(RepoBase.repo_path(repo), "overlap.git")
      {rows, cache} = paths(candidates, cache, running, now, &LiveGitPaths.read(&1, git_dir, remote, token))
      plans = plan_rows(repo, rows, running)
      {Enum.map(rows ++ plans, &describe(&1, issues, running, now)), manifest(repo), running, cache, Map.values(issues)}
    else
      _ -> {[], [], %{}, cache, []}
    end
  end

  defp issues(owner, name) do
    case OpenIssueSnapshot.fetch_issue_rows(owner, name, @max_age_ms) do
      {:ok, rows, _at} -> Map.new(rows, &{Corpus.number(&1.identifier), &1})
      _ -> %{}
    end
  end

  defp running do
    statuses = Orchestrator.status(Project.via(Orchestrator), 1_000)

    for %{state: :running, identifier: id} = row <- List.wrap(statuses),
        number = Corpus.number(id),
        into: %{},
        do: {number, row}
  end

  defp pull_row(%{"state" => "open", "number" => number} = pull, repo) when is_integer(number) and number > 0 do
    with branch when is_binary(branch) <- get_in(pull, ["head", "ref"]),
         head when is_binary(head) <- get_in(pull, ["head", "sha"]),
         base when is_binary(base) <- get_in(pull, ["base", "sha"]),
         true <- sha?(head) and sha?(base) do
      doc = Corpus.pull_document(pull, repo)
      [%{repo: repo, branch: branch, head: head, base: base, pr: number, tickets: doc.ticket_numbers, document: doc}]
    else
      _ -> []
    end
  end

  defp pull_row(_pull, _repo), do: []

  defp git_source do
    with remote when is_binary(remote) <- Tracker.clone_url(),
         {:ok, token} <- Access.require_token([]) do
      {remote, token}
    else
      _ -> {nil, nil}
    end
  end

  defp ticket_branches(repo, tickets, prs, remote, token) do
    base_ref = "refs/heads/" <> Config.base_branch()
    by_head = MapSet.new(prs, &{&1.branch, &1.head})
    active_tickets = MapSet.new(tickets)

    with true <- is_binary(remote),
         {:ok, refs} <- Git.ls_remote(remote, [base_ref, "refs/heads/aiur/*"], env: Clone.git_auth_env(token)),
         base when is_binary(base) <- refs[base_ref],
         true <- sha?(base) do
      for {"refs/heads/" <> branch, head} <- refs,
          number = Corpus.number(TicketBranch.ticket_id(branch)),
          MapSet.member?(active_tickets, number),
          sha?(head) and not MapSet.member?(by_head, {branch, head}),
          do: %{repo: repo, branch: branch, head: head, base: base, tickets: [number]}
    else
      _ -> []
    end
  end

  @doc false
  @spec paths([map()], map(), map(), integer(), ([map()] -> map())) :: {[map()], map()}
  def paths(rows, previous, running, now, read_paths) do
    keys = Enum.map(rows, &path_key/1)
    cache = previous |> Map.take(keys) |> Map.reject(fn {_key, value} -> retry?(value, now) end)

    refresh =
      rows
      |> Enum.sort_by(&{not Enum.any?(&1.tickets, fn number -> Map.has_key?(running, number) end), &1.branch})
      |> Enum.uniq_by(&path_key/1)
      |> Enum.reject(&Map.has_key?(cache, path_key(&1)))
      |> Enum.take(@path_refresh_limit)

    found = read_paths.(refresh)

    cache =
      Enum.reduce(refresh, cache, fn row, acc ->
        key = path_key(row)

        value =
          case Map.fetch(found, key) do
            {:ok, paths} ->
              safe = Enum.filter(paths, &safe_path?/1)
              {:paths, Enum.take(safe, @changed_path_limit), length(safe) == length(paths) and length(safe) <= @changed_path_limit}

            :error ->
              {:retry_at, now + 300_000}
          end

        Map.put(acc, key, value)
      end)

    rows =
      Enum.map(rows, fn row ->
        value = cache[path_key(row)]
        row |> Map.put(:paths, cached_paths(value)) |> Map.put(:paths_complete, complete_paths?(value))
      end)

    {rows, cache}
  end

  defp retry?({:retry_at, at}, now), do: at <= now
  defp retry?(_value, _now), do: false

  defp cached_paths({:paths, paths, _complete}), do: paths
  defp cached_paths(_value), do: []
  defp complete_paths?({:paths, _paths, true}), do: true
  defp complete_paths?(_value), do: false

  defp plan_rows(repo, rows, running) do
    represented = rows |> Enum.flat_map(& &1.tickets) |> MapSet.new()

    for number <- Map.keys(running), not MapSet.member?(represented, number) do
      %{repo: repo, branch: "", head: "", tickets: [number], paths: []}
    end
  end

  defp path_key(row), do: {row.base, row.head}
  defp sha?(value), do: Regex.match?(~r/\A[0-9a-f]{40}\z/, value)

  defp describe(row, issues, running, now) do
    active = Enum.filter(row.tickets, &Map.has_key?(running, &1))
    issue_docs = for n <- row.tickets, issue = issues[n] || running[n], do: Matcher.document(:issue, n, issue.title, Map.get(issue, :description))
    docs = [row[:document] | issue_docs] |> Enum.reject(&is_nil/1)

    row
    |> Map.drop([:document, :base])
    |> Map.update!(:branch, &safe_text/1)
    |> Map.merge(%{
      running: active,
      title_terms: docs |> Enum.flat_map(&Enum.to_list(&1.title_terms)) |> Enum.uniq() |> Enum.take(32),
      planned_paths: docs |> Enum.flat_map(&Enum.to_list(&1.files)) |> Enum.uniq() |> Enum.take(32),
      observed_at: now
    })
  end

  defp safe_path?(value), do: String.valid?(value) and byte_size(value) <= 960 and value == safe_text(value)
  defp safe_text(value), do: value |> String.replace(~r/[[:cntrl:]]/u, "") |> SecretRedactor.redact() |> String.slice(0, 240)

  @spec manifest(String.t()) :: [map()]
  def manifest(repo) do
    base = RepoBase.base_path(repo)
    config_root = Workflow.workflow_file_path() |> Path.dirname() |> Path.dirname()
    roots = if is_nil(Project.Context.current()), do: [base, File.cwd!()], else: [base, config_root]

    Enum.find_value(roots, [], fn root ->
      files = Path.wildcard(Path.join(root, "components/*.json"))
      if files != [], do: Enum.flat_map(files, &read_component/1)
    end)
  end

  defp read_component(path) do
    with {:ok, %{size: size}} when size <= 32_768 <- File.stat(path),
         {:ok, raw} <- File.read(path),
         {:ok, %{"id" => id, "paths" => paths}} when is_binary(id) and is_list(paths) <- Jason.decode(raw) do
      [%{id: safe_text(id), paths: Enum.filter(paths, &is_binary/1)}]
    else
      _ -> []
    end
  end
end
