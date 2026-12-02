defmodule Aiur.Config.Schema.LocalMergeQueue do
  @moduledoc false

  import Ecto.Changeset

  alias Aiur.Gateway.Capabilities

  @spec validate(Ecto.Changeset.t()) :: Ecto.Changeset.t()
  def validate(changeset) do
    case get_field(changeset, :local_queue) do
      nil -> changeset
      queue -> validate_queue(changeset, queue)
    end
  end

  defp validate_queue(changeset, queue) do
    with true <- get_field(changeset, :ci) == "external",
         true <- valid?(queue) do
      changeset
    else
      _ -> add_error(changeset, :local_queue, "requires ci: external, an absolute runner path, and a non-empty map of valid gates; see the merge policy reference")
    end
  end

  defp valid?(%{"runner" => runner, "gates" => gates} = queue) do
    Enum.all?(Map.keys(queue), &(&1 in ~w(runner gates lanes publish))) and
      command?(runner) and Path.type(runner) == :absolute and
      is_map(gates) and map_size(gates) in 1..32 and valid_gates?(gates) and
      valid_lanes?(Map.get(queue, "lanes", %{}), gates) and
      (not Map.has_key?(queue, "publish") or command?(queue["publish"]))
  end

  defp valid?(_), do: false

  defp valid_lanes?(lanes, required) when is_map(lanes) and map_size(lanes) <= 32 do
    Enum.all?(lanes, fn {label, gates} ->
      is_binary(label) and String.match?(label, ~r/\A[a-z0-9][a-z0-9:_-]{0,49}\z/) and
        valid_gates?(gates) and Enum.all?(Map.keys(gates), &(not Map.has_key?(required, &1)))
    end)
  end

  defp valid_lanes?(_, _), do: false

  defp valid_gates?(gates) when is_map(gates) and map_size(gates) <= 32 do
    Enum.all?(gates, fn {name, gate} ->
      is_binary(name) and String.match?(name, ~r/\A[a-z0-9][a-z0-9_-]{0,63}\z/) and valid_gate?(gate)
    end)
  end

  defp valid_gates?(_), do: false

  defp valid_gate?(%{"command" => command} = gate) do
    Enum.all?(Map.keys(gate), &(&1 in ~w(command requires))) and
      command?(command) and Capabilities.valid?(Map.get(gate, "requires", []))
  end

  defp valid_gate?(_), do: false

  defp command?(value) when is_binary(value), do: byte_size(value) <= 4096 and String.trim(value) != "" and not String.contains?(value, <<0>>)
  defp command?(_), do: false
end
