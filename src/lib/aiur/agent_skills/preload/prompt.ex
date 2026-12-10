defmodule Aiur.AgentSkills.Preload.Prompt do
  @moduledoc "Renders a resolved `Aiur.AgentSkills.Preload` as the worker's prompt blocks."

  alias Aiur.AgentSkills.Preload
  alias Aiur.AgentSkills.Preload.Skill
  alias Aiur.AgentSkills.Registry

  @doc """
  The prompt block, or `""` when the workspace has no readable skills.

  Mapped skills come first with their full `SKILL.md` text, then every other
  installed skill as a one-line index, then anything mapped but not installed.
  """
  @spec prompt_block(Preload.t()) :: String.t()
  def prompt_block(%Preload{} = preload) do
    if preload.mapped == [] and preload.recommended == [] and preload.index == [] and preload.missing == [] do
      ""
    else
      [
        heading(),
        mapped_section(preload),
        overflow_section(preload),
        recommended_section(preload),
        index_section(preload),
        missing_section(preload)
      ]
      |> Enum.reject(&(&1 == ""))
      |> Enum.join("\n\n")
      |> Kernel.<>("\n")
    end
  end

  @doc """
  A short pointer to the mapped skills for a resumed session, or `""` when none
  are mapped. The thread may have lost the inlined text to compaction, so this
  names each skill, its reason and its `SKILL.md` path instead of repeating it.
  """
  @spec pointer_block(Preload.t()) :: String.t()
  def pointer_block(%Preload{mapped: []}), do: ""

  def pointer_block(%Preload{} = preload) do
    entries = Enum.map_join(preload.mapped, "\n", &"- `#{&1.name}` (#{&1.reason}) — `#{&1.path}`")

    "## Skills for this ticket (pointer)\n\n" <>
      "These skills are mapped to this ticket. If their instructions are no longer in your context, re-read each `SKILL.md` before continuing.\n\n" <>
      entries <> "\n\n"
  end

  @doc "Full text of newly mapped skills for a running session, or `\"\"` when there are none."
  @spec newly_mapped_block(Preload.t()) :: String.t()
  def newly_mapped_block(%Preload{mapped: []}), do: ""

  def newly_mapped_block(%Preload{} = preload) do
    "## Newly mapped skills for this ticket\n\n" <>
      "These skills were mapped after your session started. Their instructions are inlined once below.\n\n" <>
      Enum.map_join(Preload.inlined(preload), "\n\n", &mapped_entry/1) <> "\n\n" <> overflow_note(preload)
  end

  defp heading do
    """
    ## Skills for this ticket

    Load the mapped skills first: they fit this ticket's work, and their instructions are
    inlined below so you can start without opening a file. Recommended skills also fit, but
    are listed with a path to open when the work needs them. Every other installed skill is
    listed after them as a name and description you can load on demand.\
    """
  end

  defp mapped_section(%Preload{mapped: []}), do: ""

  defp mapped_section(%Preload{} = preload) do
    case Preload.inlined(preload) do
      [] -> ""
      inlined -> "### Mapped skills (load first)\n\n" <> Enum.map_join(inlined, "\n\n", &mapped_entry/1)
    end
  end

  defp overflow_section(%Preload{overflow: []}), do: ""

  defp overflow_section(%Preload{overflow: overflow}) do
    "### Mapped skills over the inline budget (read these first, on demand)\n\n" <>
      "These are mapped to this ticket but did not fit `agent.skills.preload_max_bytes`. " <>
      "Read each `SKILL.md` at the path shown before the work that needs it.\n\n" <>
      overflow_entries(overflow)
  end

  defp overflow_note(%Preload{overflow: []}), do: ""
  defp overflow_note(%Preload{overflow: overflow}), do: "Also mapped, not inlined (read on demand):\n" <> overflow_entries(overflow) <> "\n\n"

  defp overflow_entries(overflow) do
    Enum.map_join(overflow, "\n", fn skill ->
      "- `#{skill.name}` (#{skill.reason}, #{skill.bytes} bytes) — #{skill.description || Registry.index_description(nil)}\n  Load: `#{skill.path}`"
    end)
  end

  defp mapped_entry(%Skill{} = skill) do
    ["#### `", skill.name, "` — mapped by ", skill.reason, "\n\n", String.trim(skill.text || "")]
    |> IO.iodata_to_binary()
  end

  defp recommended_section(%Preload{recommended: []}), do: ""

  defp recommended_section(%Preload{recommended: recommended}) do
    entries =
      Enum.map_join(recommended, "\n", fn skill ->
        "- `#{skill.name}` (#{skill.reason}) — #{skill.description || Registry.index_description(nil)}\n  Load: `#{skill.path}`"
      end)

    "### Recommended skills (load on demand)\n\n" <>
      "These fit this ticket but are not inlined. Read the `SKILL.md` at the path shown when the work needs it.\n\n" <>
      entries
  end

  defp index_section(%Preload{index: []}), do: ""

  defp index_section(%Preload{index: index}) do
    entries = Enum.map_join(index, "\n", &"- `#{&1.name}` — #{Registry.index_description(&1.description)}")

    "### Other installed skills (load on demand)\n\n" <> entries
  end

  defp missing_section(%Preload{missing: []}), do: ""

  defp missing_section(%Preload{missing: missing}) do
    entries = Enum.map_join(missing, "\n", &"- `#{&1.name}` (#{&1.reason})")

    "### Mapped skills not installed here\n\n" <>
      "These names are mapped to this ticket but have no `SKILL.md` in this workspace, so they\n" <>
      "are not inlined. Do not stall on them: record the gap in your workpad and carry on with\n" <>
      "the skills above.\n\n" <> entries
  end
end
