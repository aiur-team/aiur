defmodule Aiur.MainWatch.FixerImpact do
  @moduledoc false
  alias Aiur.GitHub.{Access, Comments}
  alias Aiur.MainWatch.FixerEvidence

  @extensions ~w(.ts .tsx .js .jsx .mts .cts .mjs .cjs)
  @max_files 20

  @spec annotate([map()], [String.t()], String.t(), boolean(), keyword()) :: [map()]
  def annotate([], _tests, _sha, _jobs_complete, _opts), do: []

  def annotate(prs, tests, sha, jobs_complete, opts) do
    files = Enum.map(prs, &{&1, changed_paths(&1.number, opts)})
    changed = for {_, {:ok, paths}} <- files, path <- paths, into: %{}, do: {path, true}
    {dependencies, complete} = dependencies(tests, sha, changed, opts)

    Enum.map(files, fn {pr, result} ->
      impact = impact(result, dependencies, tests != [] and jobs_complete and complete)
      Map.put(pr, :impact, impact)
    end)
  end

  defp impact({:ok, paths}, dependencies, complete) do
    cond do
      Enum.any?(paths, &Map.has_key?(dependencies, &1)) -> :touches
      complete -> :no_match
      true -> :unknown
    end
  end

  defp impact(_, _dependencies, _complete), do: :unknown

  defp changed_paths(number, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
         url = "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}/files?per_page=100",
         {:ok, files} <- Comments.fetch_repo_comment_stream(request, token, url, [], caller: "main_watch_fixer_evidence"),
         true <- length(files) < 3_000 and Enum.all?(files, &valid_file?/1) do
      paths = Enum.map(files, & &1["filename"])
      previous = for %{"previous_filename" => path} <- files, is_binary(path), do: path
      {:ok, Enum.uniq(paths ++ previous)}
    else
      {:error, _} = error -> error
      false -> {:error, :invalid_pr_files}
    end
  end

  defp valid_file?(%{"filename" => path}) when is_binary(path), do: String.trim(path) != ""
  defp valid_file?(_), do: false

  defp dependencies(tests, sha, changed, opts) do
    pending = Enum.map(tests, &{&1, :unread})
    walk(pending, %{}, true, sha, changed, opts)
  end

  defp walk([], seen, complete, _sha, _changed, _opts), do: {seen, complete}

  defp walk([{path, content} | rest], seen, complete, sha, changed, opts) do
    cond do
      Map.has_key?(seen, path) -> walk(rest, seen, complete, sha, changed, opts)
      map_size(seen) >= @max_files -> {seen, false}
      true -> read_dependencies(path, content, rest, Map.put(seen, path, true), complete, sha, changed, opts)
    end
  end

  defp read_dependencies(path, content, rest, seen, complete, sha, changed, opts) do
    content = if content == :unread, do: FixerEvidence.read_file(path, sha, opts), else: {:ok, content}

    case content do
      {:ok, text} ->
        {imports, parsed} = imports(path, text)
        {next, resolved} = resolve(imports, path, sha, changed, opts)
        walk(rest ++ next, seen, complete and parsed and resolved, sha, changed, opts)

      _ ->
        walk(rest, seen, false, sha, changed, opts)
    end
  end

  defp imports(path, text) do
    if Path.extname(path) in @extensions do
      imports = Regex.scan(~r/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/u, text, capture: :all_but_first) |> List.flatten()
      unresolved = Enum.any?(imports, &(not String.starts_with?(&1, "."))) or Regex.match?(~r/\b(?:import|require)\s*\(\s*[^"'\s]/u, text)
      {Enum.filter(imports, &String.starts_with?(&1, ".")), not unresolved}
    else
      {[], false}
    end
  end

  defp resolve(imports, source, sha, changed, opts) do
    Enum.reduce(imports, {[], true}, fn import, {pending, complete} ->
      base = Path.expand(import, "/" <> Path.dirname(source)) |> String.trim_leading("/")
      candidates = candidates(base, source)

      resolve_candidates(candidates, pending, complete, changed, sha, opts)
    end)
  end

  defp resolve_candidates([path] = candidates, pending, complete, changed, sha, opts) do
    if Map.has_key?(changed, path), do: {pending ++ [{path, :unread}], complete}, else: add_resolved(pending, complete, candidates, sha, opts)
  end

  defp resolve_candidates(candidates, pending, complete, _changed, sha, opts), do: add_resolved(pending, complete, candidates, sha, opts)

  defp add_resolved(pending, complete, candidates, sha, opts) do
    case find_file(candidates, sha, opts) do
      {:ok, path, text} -> {pending ++ [{path, text}], complete}
      _ -> {pending, false}
    end
  end

  defp candidates(base, source) do
    extension = Path.extname(base)

    cond do
      Path.extname(source) in ~w(.ts .tsx .mts .cts) and extension == ".js" ->
        stem = Path.rootname(base)
        Enum.map(~w(.ts .tsx .js .jsx), &(stem <> &1))

      Path.extname(source) in ~w(.ts .tsx .mts .cts) and extension in ~w(.mjs .cjs) ->
        stem = Path.rootname(base)
        [stem <> if(extension == ".mjs", do: ".mts", else: ".cts"), base]

      extension != "" ->
        [base]

      true ->
        Enum.map(@extensions, &(base <> &1)) ++ Enum.map(@extensions, &(base <> "/index" <> &1))
    end
  end

  defp find_file(candidates, sha, opts) do
    Enum.reduce_while(candidates, :missing, fn path, _ ->
      case FixerEvidence.read_file(path, sha, opts) do
        {:ok, text} -> {:halt, {:ok, path, text}}
        :missing -> {:cont, :missing}
        :unknown -> {:halt, :unknown}
      end
    end)
  end
end
