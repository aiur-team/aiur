defmodule Aiur.GitHub.ForeignLabels do
  @moduledoc "Finds lifecycle state labels that belong to another lane (#8831)."

  alias Aiur.GitHub.StateLabels

  @terminal ~w(done cancelled canceled)

  @doc "Active lifecycle state labels (`pc:todo`; terminal ones are ignored) whose prefix is not `prefix`."
  @spec lifecycle([String.t()], String.t()) :: [String.t()]
  def lifecycle(labels, prefix) do
    own = String.downcase(prefix)

    Enum.filter(labels, fn label ->
      case label |> String.trim() |> String.downcase() |> String.split(":", parts: 2) do
        [other, state] -> other != own and state in StateLabels.known_states() and state not in @terminal
        _other -> false
      end
    end)
  end
end
