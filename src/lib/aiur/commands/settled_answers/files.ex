defmodule Aiur.Commands.SettledAnswers.Files do
  @moduledoc """
  Reads registered repository decision files: a JSON array (or `{"decisions": [...]}`)
  of entries with `id`, `question`, `status`, `answer` and `answered_at`.
  """

  alias Aiur.Commands.SettledAnswers
  alias Aiur.PathSafety
  alias Aiur.Protocol.MapAccess

  @max_files 200
  @max_bytes 2_000_000

  @spec find(map(), Path.t(), [String.t()]) :: SettledAnswers.answer() | nil
  def find(request, workspace, patterns) do
    with [_ | _] <- patterns,
         {:ok, root} <- PathSafety.canonicalize(workspace) do
      entries =
        patterns
        |> Enum.flat_map(&expand(root, &1))
        |> Enum.uniq_by(&elem(&1, 0))
        |> Enum.filter(fn {_path, scope} -> in_scope?(scope, request) end)
        |> Enum.take(@max_files)
        |> Enum.flat_map(fn {path, _scope} -> answered(root, path) end)

      ids = request_ids(request.payload)

      # An exact id match outranks a matching question.
      Enum.find_value(entries, &match_id(&1, ids)) || Enum.find_value(entries, &match_question(&1, request.question))
    else
      _ -> nil
    end
  end

  # Returns each file with the folder names its pattern's wildcards matched.
  defp expand(root, pattern) do
    literal = pattern |> Path.dirname() |> Path.split() |> Enum.reject(&wildcard?/1)

    root
    |> Path.join(pattern)
    |> Path.wildcard()
    |> Enum.sort()
    |> Enum.map(&{&1, scope_folders(Path.relative_to(&1, root), literal)})
  end

  defp scope_folders(relative, literal) do
    folders = relative |> Path.dirname() |> Path.split()
    Enum.map((folders -- literal) -- ["."], &String.downcase/1)
  end

  defp wildcard?(part), do: String.contains?(part, ["*", "?", "{"])

  # `docs/*/decisions.json` holds one list per game or feature, and their ids and
  # questions repeat. Such a file applies only when the request names its segment.
  defp in_scope?([], _request), do: true

  defp in_scope?(scope, %{issue: issue, question: question, payload: payload}) do
    labels = Enum.map(Map.get(issue, :labels) || [], &(&1 |> String.downcase() |> String.split(":") |> List.last()))
    text = String.downcase(Enum.join([question, Map.get(issue, :title), inspect(MapAccess.get(payload, :context))], " "))

    Enum.all?(scope, fn segment ->
      segment in labels or Regex.match?(~r/(?<![\w-])#{Regex.escape(segment)}(?![\w-])/u, text)
    end)
  end

  # A symlink in the checkout must not lead outside it.
  defp answered(root, path) do
    with {:ok, real} <- PathSafety.canonicalize(path),
         true <- String.starts_with?(real, root <> "/"),
         {:ok, %File.Stat{type: :regular, size: size}} when size <= @max_bytes <- File.stat(real),
         {:ok, body} <- File.read(real),
         {:ok, json} <- Jason.decode(body) do
      relative = Path.relative_to(path, root)

      for %{"answer" => answer} = entry <- entries(json),
          Map.get(entry, "status", "answered") == "answered",
          is_binary(answer) and String.trim(answer) != "",
          do: {relative, entry}
    else
      _ -> []
    end
  end

  defp entries(list) when is_list(list), do: list
  defp entries(%{"decisions" => list}) when is_list(list), do: list
  defp entries(_json), do: []

  defp request_ids(payload) do
    [:decision_id, :source_id, :topic]
    |> Enum.map(&MapAccess.get(payload, &1))
    |> Enum.filter(&(is_binary(&1) and &1 != ""))
  end

  defp match_id({_path, %{"id" => id}} = found, ids), do: if(id in ids, do: result(found))
  defp match_id(_found, _ids), do: nil

  defp match_question({_path, %{"question" => question}} = found, wanted) when is_binary(question),
    do: if(SettledAnswers.normalize(question) == wanted, do: result(found))

  defp match_question(_found, _wanted), do: nil

  defp result({path, entry}) do
    %{
      question: to_string(entry["question"]),
      answer: entry["answer"],
      source: "#{path}##{entry["id"]}",
      answered_at: entry["answered_at"]
    }
  end
end
