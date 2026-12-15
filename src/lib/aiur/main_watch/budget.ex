defmodule Aiur.MainWatch.Budget do
  @moduledoc false

  @spec request(:atomics.atomics_ref(), map(), (map() -> term()), pos_integer()) :: term()
  def request(counter, call, request, limit) do
    optional? = Map.get(call, :main_watch_optional, false) or Map.get(call, :caller) in ~w(main_watch_suspects ci_failure_digest)

    cond do
      optional? and :atomics.get(counter, 1) >= limit - 16 -> {:error, :main_watch_request_limit}
      :atomics.add_get(counter, 1, 1) <= limit -> request.(call)
      true -> {:error, :main_watch_request_limit}
    end
  end
end
