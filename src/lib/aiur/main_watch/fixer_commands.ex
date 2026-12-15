defmodule Aiur.MainWatch.FixerCommands do
  @moduledoc false
  alias Aiur.GitHub.CIRecovery
  alias Aiur.MainWatch.FixerEvidence

  @spec from_workflows([map()], [map()], String.t(), keyword()) :: [String.t()]
  def from_workflows(_runs, [], _sha, _opts), do: []

  def from_workflows(runs, jobs, sha, opts) do
    runs
    |> Enum.flat_map(&workflow_commands(&1, jobs, sha, opts))
    |> Enum.uniq()
  end

  defp workflow_commands(run, jobs, sha, opts) do
    with {:ok, %{"path" => path}} when is_binary(path) <- CIRecovery.read("/actions/runs/#{run.id}", Keyword.put(opts, :caller, "main_watch_fixer_evidence")),
         [path | _] <- String.split(path, "@", parts: 2),
         true <- String.starts_with?(path, ".github/workflows/"),
         {:ok, text} <- FixerEvidence.read_file(path, sha, opts),
         {:ok, %{"jobs" => definitions}} when is_map(definitions) <- YamlElixir.read_from_string(text) do
      for job <- jobs,
          job.run_id == run.id,
          {id, definition} <- definitions,
          matches_job?(job.name, id, definition),
          step <- steps(definition),
          failed_step?(step, job.steps),
          command <- commands(step),
          do: command
    else
      _ -> []
    end
  end

  defp matches_job?(name, id, definition) when is_binary(name) and is_map(definition) do
    configured = Map.get(definition, "name", id)

    if is_binary(configured) do
      prefix = configured |> String.split("${{", parts: 2) |> hd() |> String.trim()
      prefix != "" and String.starts_with?(name, prefix)
    else
      false
    end
  end

  defp matches_job?(_, _, _), do: false
  defp steps(%{"steps" => steps}) when is_list(steps), do: steps
  defp steps(_), do: []

  defp failed_step?(%{} = step, observed) do
    name = Map.get(step, "name", Map.get(step, "run"))

    is_binary(name) and
      Enum.any?(observed, fn observed_step ->
        observed_step["name"] in [name, "Run " <> name] and observed_step["conclusion"] in ["failure", "timed_out"]
      end)
  end

  defp failed_step?(_, _), do: false

  defp commands(%{"run" => script}) when is_binary(script) do
    script
    |> String.split("\n")
    |> Enum.map(&String.trim/1)
    |> Enum.filter(&Regex.match?(~r/^(?:pnpm|npm|yarn|bun|mix|cargo|go)\s+.*\btest(?:\b|:)/u, &1))
    |> Enum.flat_map(&local_command/1)
  end

  defp commands(_), do: []

  defp local_command(line) do
    if String.contains?(line, ["$", "`", ";", "&&", "||", "|"]) do
      case Regex.run(~r/^pnpm\s+.*\brun\s+(test:[A-Za-z0-9_-]+)(?:\s|$)/u, line, capture: :all_but_first) do
        [script] -> ["pnpm -r --if-present run #{script}"]
        _ -> []
      end
    else
      [line]
    end
  end
end
