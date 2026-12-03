defmodule Aiur.GitHub.RequestOrigin do
  @moduledoc false

  @view_origin_key :aiur_github_view_origin

  @type origin :: boolean() | String.t()

  @spec set_dashboard_page(atom()) :: :ok
  def set_dashboard_page(page) do
    Process.put(@view_origin_key, "dashboard:" <> Atom.to_string(page))
    :ok
  end

  @spec origin() :: origin()
  def origin do
    case Process.get(@view_origin_key, :unset) do
      :unset -> inherited_origin([self() | List.wrap(Process.get(:"$callers"))])
      origin -> origin
    end
  end

  @spec view_originated?() :: boolean()
  def view_originated?, do: origin() != false

  @spec mark(map()) :: map()
  def mark(request) do
    case origin() do
      caller when is_binary(caller) -> Map.merge(request, %{caller: caller, view_originated?: true})
      originated? -> Map.put(request, :view_originated?, originated?)
    end
  end

  @spec carry(origin(), (-> result)) :: result when result: term()
  def carry(origin, fun) when is_function(fun, 0) do
    previous = Process.put(@view_origin_key, origin)

    try do
      fun.()
    after
      restore(previous)
    end
  end

  defp inherited_origin(pids) do
    origins = Enum.map(pids, &process_origin/1)

    case Enum.find(origins, :unset, &(&1 != :unset and &1 != true)) do
      :unset -> true in origins
      origin -> origin
    end
  end

  defp process_origin(pid) when is_pid(pid) do
    case Process.info(pid, :dictionary) do
      {:dictionary, dictionary} ->
        case Keyword.fetch(dictionary, @view_origin_key) do
          {:ok, origin} -> origin
          :error -> if(match?({:label, {Phoenix.LiveView, _, _}}, Process.info(pid, :label)), do: true, else: :unset)
        end

      nil ->
        :unset
    end
  end

  defp process_origin(_other), do: :unset

  defp restore(nil), do: Process.delete(@view_origin_key)
  defp restore(previous), do: Process.put(@view_origin_key, previous)
end
