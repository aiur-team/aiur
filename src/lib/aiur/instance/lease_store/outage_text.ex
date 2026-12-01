defmodule Aiur.Instance.LeaseStore.OutageText do
  @moduledoc false

  @spec current() :: {boolean(), String.t()}
  def current do
    case Aiur.Config.settings() do
      {:ok, %{instance: %{ownership: "github"}}} ->
        {false, "Shared lease store unavailable; ownership continues on GitHub, run leases are off."}

      _ ->
        {true, "Shared ownership cannot be checked; dispatch is held and observers fail closed."}
    end
  end
end
