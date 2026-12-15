defmodule Aiur.MainWatch.Backfill do
  @moduledoc false
  alias Aiur.GitHub.Access
  alias Aiur.MainWatch.State

  @spec prioritize([String.t()], (String.t() -> boolean())) :: [String.t()]
  def prioritize(commits, failed?) do
    case Enum.find(commits, failed?) do
      nil -> commits
      sha -> Enum.take_while(commits, &(&1 != sha)) ++ [sha]
    end
  end

  @spec older_green([String.t()], [String.t()], keyword(), (String.t(), keyword() -> term())) :: [map()]
  def older_green(commits, primary, opts, fetch) do
    request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
    opts = Keyword.put(opts, :request_fun, fn call -> request.(Map.put(call, :main_watch_optional, true)) end)

    commits
    |> Enum.drop(length(primary))
    |> Enum.find_value(fn sha -> green(fetch.(sha, opts)) end)
    |> List.wrap()
  end

  defp green({:ok, observation}), do: if(State.observation_status(observation) == :green, do: observation)
  defp green(_result), do: nil
end
