defmodule AiurWeb.BuildActivity.Projection do
  @moduledoc false

  alias Aiur.Protocol.NodeJSON
  alias AiurWeb.Build.{Index, Payload}
  alias AiurWeb.BuildActivity.Scope

  @spec read(map(), non_neg_integer(), pos_integer(), keyword()) :: {:ok, map()} | {:error, atom()}
  def read(scope, offset, limit, opts \\ []) do
    with {:ok, board} <- read_board(opts),
         true <- Scope.matches?(board[:repo], scope.repository) do
      project(board, scope, offset, limit)
    else
      false -> {:error, :not_found}
      {:error, _reason} -> {:error, :unavailable}
    end
  end

  defp read_board(opts) do
    case Keyword.fetch(opts, :read_board) do
      {:ok, fun} -> fun.()
      :error -> Index.project(Aiur.Project.whereis(Index), 4_000, &Map.put(&1, :now, &2))
    end
  catch
    :exit, _error -> {:error, :unavailable}
  end

  defp project(board, scope, offset, limit) do
    choose = fn rows -> Enum.filter(rows, &Scope.includes?(scope, &1.id)) end
    sections = Map.new(board.sections, fn {name, rows} -> {name, choose.(rows)} end)
    rows = board |> Map.take([:lanes, :features, :history_meta, :sources]) |> Map.merge(%{sections: sections, hist: choose.(board.hist)})
    members = sections |> Map.values() |> List.flatten(rows.hist) |> Enum.map(& &1.id)
    request = Payload.scrub(%{repository: scope.repository, members: members, board: rows, now: board[:now], offset: offset, limit: limit})

    case NodeJSON.call("build_activity/index.cts", request) do
      {:ok, %{"contract" => "aiur.build_activity"} = doc} -> {:ok, doc}
      _failure -> {:error, :unavailable}
    end
  end
end
