defmodule Aiur.OverlapReviewer.LiveIndex do
  @moduledoc false

  alias Aiur.AgentRunner.OverlapPrompt
  alias Aiur.Instance.{Identity, LeaseStore}
  alias Aiur.OverlapReviewer.{Corpus, Matcher}
  alias Aiur.Project.{Context, Registry, Table}

  @max_age_ms 600_000
  @max_peer_bytes 3_000
  @max_output_bytes 16_000_000
  @max_wait_ms 2_000

  @spec match([map()], [map()], [map()], integer(), map() | nil) :: {:ok, map()} | :unavailable
  def match(local, peers, manifest, now, admission \\ nil) do
    case System.find_executable("node") do
      nil ->
        :unavailable

      node ->
        script = Path.join(:code.priv_dir(:aiur), "overlap/index.ts")
        input = Jason.encode!(%{local: local, peers: peers, manifest: manifest, now: now, admission: admission})
        run(node, script, input)
    end
  end

  @doc false
  @spec admission_issue(map()) :: [map()]
  def admission_issue(issue) do
    case Corpus.number(Map.get(issue, :identifier)) do
      number when is_integer(number) ->
        doc = Matcher.document(:issue, number, Map.get(issue, :title), Map.get(issue, :description))
        [%{ticket: number, fingerprint: OverlapPrompt.fingerprint(issue), paths: Enum.sort(doc.files)}]

      _ ->
        []
    end
  end

  defp run(node, script, input) do
    port = Port.open({:spawn_executable, node}, [:binary, :exit_status, :use_stdio, :hide, args: [script], env: [{~c"NODE_OPTIONS", false}]])
    deadline = System.monotonic_time(:millisecond) + @max_wait_ms

    try do
      Port.command(port, [input, "\n"])
      collect(port, deadline, [], 0)
    after
      if Port.info(port), do: Port.close(port)
    end
  rescue
    ArgumentError -> :unavailable
  end

  defp collect(port, deadline, chunks, size) do
    receive do
      {^port, {:data, data}} when size + byte_size(data) <= @max_output_bytes ->
        collect(port, deadline, [data | chunks], size + byte_size(data))

      {^port, {:exit_status, 0}} ->
        case Jason.decode(chunks |> Enum.reverse() |> IO.iodata_to_binary()) do
          {:ok, %{"rows" => rows, "matches" => matches} = result} when is_list(rows) and is_list(matches) -> {:ok, result}
          _ -> :unavailable
        end

      {^port, _failure} ->
        :unavailable
    after
      max(deadline - System.monotonic_time(:millisecond), 0) -> :unavailable
    end
  end

  @spec rows_for_peers() :: [map()]
  def rows_for_peers do
    [nil | Registry.project_ids()]
    |> Enum.flat_map(&snapshot/1)
    |> Enum.sort_by(fn row -> {row["running"] == [], -row["observed_at"], row["repo"], row["branch"]} end)
    |> Enum.reduce_while({[], @max_peer_bytes}, fn row, {rows, budget} ->
      compact = row |> Map.update!("paths", &Enum.take(&1, 32)) |> Map.update("paths_complete", false, &(&1 == true and length(row["paths"]) <= 32))
      size = byte_size(Jason.encode!(compact)) + 1
      if size <= budget, do: {:cont, {[compact | rows], budget - size}}, else: {:cont, {rows, budget}}
    end)
    |> elem(0)
    |> Enum.reverse()
  end

  @spec other_rows() :: [map()]
  def other_rows do
    source = Context.current_id()
    local = [nil | Registry.project_ids()] |> List.delete(source) |> Enum.flat_map(&snapshot/1)
    local ++ peer_rows()
  end

  @spec current_rows() :: [map()]
  def current_rows, do: snapshot(Context.current_id())

  @spec current_row?(map(), integer()) :: boolean()
  def current_row?(%{"observed_at" => observed_at}, now) when is_integer(observed_at),
    do: observed_at >= now - @max_age_ms and observed_at <= now + 30_000

  def current_row?(_row, _now), do: false

  defp peer_rows do
    with true <- LeaseStore.configured?(),
         {:ok, rows} <- LeaseStore.list_live() do
      own = Identity.current()

      for %{instance_id: id, metadata: %{"data" => %{"work_overlap" => work}}} <- rows,
          id != own,
          is_list(work),
          row <- work,
          valid_peer_row?(row),
          do: Map.put(row, "machine", id)
    else
      _ -> []
    end
  end

  defp valid_peer_row?(%{
         "repo" => repo,
         "branch" => branch,
         "head" => head,
         "tickets" => tickets,
         "running" => running,
         "title_terms" => terms,
         "planned_paths" => planned,
         "paths" => paths,
         "components" => components,
         "observed_at" => at
       }) do
    is_binary(repo) and Regex.match?(~r/\A[a-z0-9_.-]+\/[a-z0-9_.-]+\z/, repo) and is_binary(branch) and is_binary(head) and
      is_integer(at) and Enum.all?([tickets, running], &valid_list?(&1, fn n -> is_integer(n) and n > 0 end)) and
      Enum.all?([terms, planned, paths, components], &valid_list?(&1, fn s -> is_binary(s) and byte_size(s) <= 960 end))
  end

  defp valid_peer_row?(_row), do: false

  defp valid_list?(value, predicate), do: is_list(value) and length(value) <= 300 and Enum.all?(value, predicate)

  defp snapshot(project) do
    with table when not is_nil(table) <- Table.ref(OverlapPrompt, project),
         [{:snapshot, %{rows: rows, observed_at: now}}] <- :ets.lookup(table, :snapshot),
         true <- System.system_time(:millisecond) - now <= @max_age_ms do
      rows
    else
      _ -> []
    end
  rescue
    ArgumentError -> []
  end
end
