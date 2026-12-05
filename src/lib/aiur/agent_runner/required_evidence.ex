defmodule Aiur.AgentRunner.RequiredEvidence do
  @moduledoc """
  Per-label evidence required before human-review (`gates.handoff.required_evidence`).

  An item `name` is a JSON report at `.aiur/evidence/<name>.json` in the workspace with `"pass": true`;
  `check:<name>` is a PR check run that concluded `success` at the PR head. An operator waives an item
  by labelling the ticket `evidence-waived:<item>`.
  """

  alias Aiur.GitHub.Client, as: GitHubClient

  @spec check([String.t()], Path.t() | nil, String.t(), keyword()) :: :ok | {:missing, [String.t()]}
  def check(labels, workspace, head, opts) do
    labels = Enum.map(labels, &String.downcase/1)

    missing =
      for {label, items} <- required(opts), String.downcase(label) in labels, item <- items, "evidence-waived:#{String.downcase(item)}" not in labels, reduce: [] do
        acc -> acc ++ List.wrap(problem(item, workspace, head, opts))
      end

    if missing == [], do: :ok, else: {:missing, missing}
  end

  defp required(opts) do
    case Keyword.fetch(opts, :required_evidence) do
      {:ok, map} -> map
      :error -> configured()
    end
  end

  defp configured do
    case Aiur.Config.settings() do
      {:ok, settings} -> settings.gates.handoff.required_evidence
      _ -> %{}
    end
  end

  defp problem("check:" <> name = item, _workspace, head, opts) do
    fetch = Keyword.get(opts, :ci_status_fetcher, &GitHubClient.fetch_commit_ci_status/1)

    case fetch.(head) do
      {:ok, %{check_runs: runs}} ->
        if Enum.any?(runs, &(&1["name"] == name and &1["conclusion"] == "success")),
          do: nil,
          else: "#{item}: PR check `#{name}` has not concluded success at head #{head}"

      _unreadable ->
        "#{item}: PR checks at head #{head} could not be read"
    end
  end

  # Daemon-side callers (orphan release) have no workspace to read; a report is only checkable at an agent handoff.
  defp problem(_name, nil, _head, _opts), do: nil

  defp problem(name, workspace, _head, _opts) do
    path = ".aiur/evidence/#{name}.json"

    with true <- is_binary(workspace) and Path.type(name) == :relative and not String.contains?(name, ".."),
         {:ok, raw} <- File.read(Path.join(workspace, path)),
         {:ok, %{"pass" => true}} <- Jason.decode(raw) do
      nil
    else
      {:ok, _failing} -> "#{name}: #{path} does not report `\"pass\": true`"
      _ -> "#{name}: write a JSON report with `\"pass\": true` at #{path} in the workspace"
    end
  end
end
