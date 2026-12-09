defmodule Aiur.GitHub.ForeignLabels do
  @moduledoc "Finds lifecycle state labels that belong to another lane (#8831)."

  alias Aiur.GitHub.StateLabels

  @doc "Lifecycle state labels (`pc:todo`) whose prefix is not `prefix`."
  @spec lifecycle([String.t()], String.t()) :: [String.t()]
  def lifecycle(labels, prefix) do
    own = String.downcase(prefix)

    Enum.filter(labels, fn label ->
      case label |> String.trim() |> String.downcase() |> String.split(":", parts: 2) do
        [other, state] -> other != own and state in StateLabels.known_states()
        _other -> false
      end
    end)
  end
end
