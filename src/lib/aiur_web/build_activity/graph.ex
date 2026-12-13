defmodule AiurWeb.BuildActivity.Graph do
  @moduledoc false

  alias Aiur.BuildOrder.Published
  alias Aiur.BuildOrdersCLI
  alias Aiur.Protocol.NodeJSON
  alias AiurWeb.BuildActivity.Scope

  @spec read(map(), String.t() | nil, keyword()) :: {:ok, map()} | {:error, atom()}
  def read(scope, root, opts) do
    with true <- is_nil(root) or (numeric?(root) and Scope.includes?(scope, root)),
         {:ok, doc} <- read_published(root, opts),
         repository when is_binary(repository) <- doc["repository"],
         true <- String.downcase(repository) == scope.repository do
      scope_document(doc, scope, root)
    else
      {:error, _reason} -> {:error, :unavailable}
      _denied -> {:error, :not_found}
    end
  end

  defp read_published(root, opts) do
    fetch = Keyword.get(opts, :read_build_order, &BuildOrdersCLI.published/1)
    fetch.([cached_only: true] ++ if(is_nil(root), do: [], else: [root: root]))
  catch
    :exit, _reason -> {:error, :unavailable}
  end

  defp scope_document(doc, scope, root) do
    pack = if root, do: doc["build_order_id"] |> String.split(":") |> List.last()
    frequencies = Enum.frequencies_by(doc["tickets"], & &1["id"])

    tickets =
      doc["tickets"]
      |> Enum.flat_map(fn ticket ->
        id = member_id(ticket, scope.repository, pack)

        if id && frequencies[ticket["id"]] == 1 && Scope.includes?(scope, id) do
          identity = %{"repository" => scope.repository, "id" => id, "kind" => if(ticket["number"], do: "ticket", else: "planning")}
          [Map.put(ticket, "activity_identity", identity)]
        else
          []
        end
      end)

    request = %{kind: "graph", document: Map.delete(doc, "tickets"), members: tickets, repository: scope.repository, root: root}

    case NodeJSON.call("build_activity/index.cts", request) do
      {:ok, %{"contract" => "aiur.build_order"} = scoped} -> {:ok, aggregate(scoped)}
      _failure -> {:error, :unavailable}
    end
  end

  defp aggregate(%{"tickets" => tickets, "edges" => edges, "sources" => sources} = doc) do
    ids = MapSet.new(tickets, & &1["id"])
    pairs = for %{"from" => from, "to" => to, "kind" => "depends_on"} <- edges, do: {to, from}
    waves = Published.waves(Enum.sort(ids), pairs, tickets)
    wave_by_id = for wave <- waves, id <- wave["tickets"], into: %{}, do: {id, wave["index"]}
    tickets = Enum.map(tickets, &Map.put(&1, "wave", wave_by_id[&1["id"]]))
    opts = [unavailable?: get_in(sources, ["tracker", "status"]) == "unknown", observed_at: get_in(sources, ["tracker", "observed_at"])]

    Map.merge(doc, %{
      "tickets" => tickets,
      "waves" => waves,
      "features" => group_progress(doc["features"], tickets, "feature", opts),
      "epics" => group_progress(doc["epics"], tickets, "epic", opts),
      "lanes" => group_progress(doc["lanes"], tickets, "lane", opts),
      "progress" => Published.aggregate_progress(tickets, opts),
      "critical_path" => Published.critical_path(Enum.sort(ids), pairs, tickets, available?: !opts[:unavailable?])
    })
  end

  defp member_id(%{"number" => number, "url" => url}, repository, _pack) when is_integer(number) and is_binary(url) do
    issue = Integer.to_string(number)
    expected = "/" <> repository <> "/issues/" <> issue

    with %URI{scheme: "https", host: "github.com", path: path, userinfo: nil} when is_binary(path) <- URI.parse(url),
         true <- String.downcase(path) == expected do
      issue
    else
      _different_issue -> nil
    end
  end

  defp member_id(%{"number" => nil, "id" => id, "provenance" => "planned"}, _repository, pack)
       when is_binary(id) and is_binary(pack),
       do: "pack:" <> pack <> "/" <> id

  defp member_id(_ticket, _repository, _pack), do: nil

  defp group_progress(records, tickets, key, opts) do
    by_key = Enum.group_by(tickets, & &1[key])
    Enum.map(records, fn record -> Map.put(record, "progress", Published.aggregate_progress(Map.get(by_key, record["key"], []), opts)) end)
  end

  defp numeric?(value), do: is_binary(value) and Regex.match?(~r/\A[1-9][0-9]{0,9}\z/, value)
end
