defmodule Aiur.Tracker.StateAdmission do
  @moduledoc false

  # Tracker adapters check the authoritative state inside their write boundary.
  # The caller owns policy and scopes it to this synchronous adapter call.
  @spec with_check((term(), term() -> :ok | {:error, term()}), (-> result)) :: result when result: term()
  def with_check(check, fun) do
    previous = Process.put(__MODULE__, check)

    try do
      fun.()
    after
      if is_nil(previous), do: Process.delete(__MODULE__), else: Process.put(__MODULE__, previous)
    end
  end

  @spec active?() :: boolean()
  def active?, do: is_function(Process.get(__MODULE__), 2)

  @spec check(term(), term()) :: :ok | {:error, term()}
  def check(from, to) do
    case Process.get(__MODULE__) do
      nil -> :ok
      check -> check.(from, to)
    end
  end
end
