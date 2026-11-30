defmodule Aiur.ReviewPolicy do
  @moduledoc "Review policy configuration projection and bridge to the release's TypeScript gate."

  @legacy %{mode: "legacy", source: "built-in", basis: "existing review rules"}

  @spec effective(map(), String.t() | nil) :: map()
  def effective(policy, ticket \\ nil)

  def effective(%{review_policy: %{"mode" => mode, "basis" => basis} = policy}, ticket) do
    case get_in(policy, ["tickets", ticket]) do
      %{"mode" => mode, "basis" => basis} -> %{mode: mode, source: "ticket ##{ticket}", basis: basis}
      _ -> %{mode: mode, source: "repository", basis: basis}
    end
  end

  def effective(_policy, _ticket), do: @legacy

  @spec current(String.t() | nil) :: map()
  def current(ticket \\ nil) do
    case Aiur.Config.settings() do
      {:ok, settings} -> effective(settings.merge_policy, ticket)
      {:error, _} -> %{mode: "unavailable", source: "configuration", basis: "settings unavailable"}
    end
  end

  @spec describe(map()) :: String.t()
  def describe(%{mode: mode, source: source, basis: basis}), do: "#{mode} (#{source}, #{basis})"

  @spec ticket_overrides(map()) :: [{String.t(), map()}]
  def ticket_overrides(%{review_policy: %{"tickets" => tickets}} = policy),
    do: tickets |> Map.keys() |> Enum.sort_by(&String.to_integer/1) |> Enum.map(&{&1, effective(policy, &1)})

  def ticket_overrides(_policy), do: []

  @spec status() :: map()
  def status do
    case Aiur.Config.settings() do
      {:ok, settings} -> %{repository: effective(settings.merge_policy), tickets: Map.new(ticket_overrides(settings.merge_policy))}
      {:error, _} -> %{repository: %{mode: "unavailable", source: "configuration", basis: "settings unavailable"}, tickets: %{}}
    end
  end

  @spec ticket_ref(map(), String.t()) :: String.t() | nil
  def ticket_ref(%{"head" => %{"ref" => ref, "repo" => %{"full_name" => repo}}}, configured_repo) when is_binary(ref) and is_binary(repo) and is_binary(configured_repo) do
    if String.downcase(repo) == String.downcase(configured_repo), do: ref
  end

  def ticket_ref(_pr, _repo), do: nil

  @doc false
  @spec resolve_repository(map()) :: map()
  def resolve_repository(%Aiur.Config.Schema{tracker: %{github: %{repo: nil}}} = settings),
    do: put_in(settings.tracker.github.repo, Aiur.GitHub.Config.repo(settings))

  def resolve_repository(settings), do: settings

  @spec for_pull_request(map(), String.t() | nil, [String.t()], pos_integer()) :: map()
  def for_pull_request(policy, branch_ticket, linked_tickets, number) do
    canonical =
      case policy do
        %{review_policy: %{"tickets" => %{^branch_ticket => %{"pull_request" => bound}}}} when number != bound -> effective(policy)
        _ -> effective(policy, branch_ticket)
      end

    with %{mode: mode, source: source} when mode != "legacy" and (mode != "required" or source == "repository") <- canonical do
      Enum.find_value(linked_tickets, canonical, &required_override(policy, &1))
    end
  end

  # A PR author can edit closing links, so they can only add a required gate.
  defp required_override(policy, ticket) do
    case effective(policy, ticket) do
      %{mode: "required", source: "ticket #" <> _} = required -> required
      _ -> nil
    end
  end

  @spec refusals(map(), map()) :: [String.t()]
  def refusals(%{review_evidence: evidence, head: head, author_id: author, ticket: ticket}, %{mode: mode}) do
    input = Map.merge(evidence, %{mode: mode, head: head, author: author, ticket: ticket})

    with node when is_binary(node) <- System.find_executable("node"),
         {:ok, source} <- File.read(Application.app_dir(:aiur, "priv/review_policy.ts")),
         {result, 0} <- System.cmd(node, ["--input-type=commonjs", "-e", source, Jason.encode!(input)], stderr_to_stdout: true, env: [{"NODE_OPTIONS", nil}]),
         {:ok, reason} <- Jason.decode(result),
         true <- is_nil(reason) or is_binary(reason) do
      List.wrap(reason)
    else
      _ -> ["review policy evaluator unavailable"]
    end
  rescue
    _ -> ["review policy evaluator unavailable"]
  end

  def refusals(_pr, _policy), do: ["review policy evidence unavailable"]
end
