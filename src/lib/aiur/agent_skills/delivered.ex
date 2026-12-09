defmodule Aiur.AgentSkills.Delivered do
  @moduledoc """
  Tracks which mapped skills a ticket's session has already been given in full,
  so a label added mid-ticket inlines only its newly mapped skills on the next
  turn instead of resending the rest (or never delivering them).
  """

  alias Aiur.AgentSkills.Preload
  alias Aiur.AgentSkills.Preload.Prompt

  @doc "Record `preload`'s mapped skills as delivered, replacing any earlier record (a new session)."
  @spec reset(Path.t() | nil, Preload.t() | nil) :: :ok
  def reset(workspace, %Preload{} = preload) when is_binary(workspace), do: write(workspace, names(preload))
  def reset(_workspace, _preload), do: :ok

  @doc """
  The prompt block inlining skills mapped since the last delivery, or `""`.

  Records the full mapped set as delivered. With no earlier record there is
  nothing to compare against, so the current set is recorded and nothing is inlined.
  """
  @spec newly_mapped_block(Path.t() | nil, Preload.t() | nil) :: String.t()
  def newly_mapped_block(workspace, %Preload{} = preload) when is_binary(workspace) do
    current = names(preload)

    case read(workspace) do
      nil ->
        write(workspace, current)
        ""

      delivered ->
        write(workspace, Enum.uniq(delivered ++ current))
        Prompt.newly_mapped_block(%{preload | mapped: Enum.reject(preload.mapped, &(&1.name in delivered))})
    end
  end

  def newly_mapped_block(_workspace, _preload), do: ""

  defp names(%Preload{mapped: mapped}), do: Enum.map(mapped, & &1.name)

  defp path(workspace), do: Path.join([workspace, "logs", "skills-delivered.json"])

  defp read(workspace) do
    with {:ok, body} <- File.read(path(workspace)),
         {:ok, names} when is_list(names) <- Jason.decode(body) do
      names
    else
      _missing_or_unreadable -> nil
    end
  end

  defp write(workspace, names) do
    File.mkdir_p(Path.dirname(path(workspace)))
    File.write(path(workspace), Jason.encode!(names))
    :ok
  end
end
