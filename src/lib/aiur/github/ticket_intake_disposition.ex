defmodule Aiur.GitHub.TicketIntakeDisposition do
  @moduledoc false

  alias Aiur.GitHub.Labels

  @heading ~r/^ {0,3}[#]{1,6}[ \t]+/
  @acceptance ~r/^ {0,3}[#]{1,6}[ \t]+acceptance(?: criteria| checks| tests)?[ \t]*#*[ \t]*$/i
  @feature ~r/\Afeature:[a-z0-9][a-z0-9-]{0,41}\z/i
  @example ~r/<!--.*?(?:-->|\z)|^ {0,3}(`{3,}|~{3,})[^\n]*\n.*?(?:^ {0,3}\1[ \t]*\r?$|\z)/ms
  @reference ~r/^\s*(?:Feature|Epic):\s*(?:#([1-9]\d*)|(?:\[[^\]]+\]\()?https:\/\/github\.com\/([^\/]+\/[^\/]+)\/issues\/[1-9]\d*\)?)\s*$/i

  @spec parked(String.t()) :: [String.t()]
  def parked(prefix), do: ["needs-triage", "#{prefix}:parked"]

  @spec prepare(Aiur.GitHub.TicketIntake.proposal(), keyword()) :: {Aiur.GitHub.TicketIntake.proposal(), keyword()}
  def prepare(proposal, opts) do
    case opts[:intake_prefix] do
      prefix when is_binary(prefix) -> assign(proposal, opts, prefix)
      _ -> {proposal, opts}
    end
  end

  defp assign(proposal, opts, prefix) do
    cond do
      Enum.any?(proposal.labels, &disposed?/1) ->
        {proposal, opts}

      ready?(proposal) ->
        label = "#{prefix}:todo"
        {append(proposal, [label]), Keyword.put(opts, :intake_queue_label, label)}

      true ->
        {append(proposal, parked(prefix)), opts}
    end
  end

  defp append(proposal, labels), do: %{proposal | labels: Enum.sort(proposal.labels ++ labels)}

  defp disposed?(label) do
    case String.split(String.downcase(label), ":", parts: 2) do
      ["human", "todo"] -> true
      ["epic", _slug] -> true
      [_prefix, "executor:" <> _owner] -> true
      [_prefix, suffix] -> suffix in Labels.state_suffixes() or suffix in ~w(canceled paused parked queued conversation executor)
      [name] -> name in ~w(needs-triage build-order epic)
    end
  end

  defp ready?(proposal) do
    lines = proposal.body |> String.replace(@example, "") |> String.split(~r/\r?\n/)

    acceptance?(lines) and
      (Enum.any?(proposal.labels, &Regex.match?(@feature, &1)) or Enum.any?(lines, &references?(&1, proposal.repository)))
  end

  defp acceptance?(lines) do
    lines
    |> Enum.drop_while(&(not Regex.match?(@acceptance, &1)))
    |> Enum.drop(1)
    |> Enum.take_while(&(not Regex.match?(@heading, &1)))
    |> Enum.any?(&Regex.match?(~r/[\p{L}\p{N}]/u, &1))
  end

  defp references?(line, repository) do
    case Regex.run(@reference, line) do
      [_, local] -> local != ""
      [_, "", repo] -> String.downcase(repo) == repository
      _ -> false
    end
  end
end
