defmodule Aiur.ReviewPolicy do
  @moduledoc "Projects review policy configuration for operator and worker surfaces."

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

  # Only a gate mode engages managed landing; agent-review keys alone keep the legacy gate.
  @spec configured?(map()) :: boolean()
  def configured?(policy), do: match?(%{"mode" => _}, Map.get(policy, :review_policy))

  @default_fix_up_to_priority 2
  @default_always_human_paths [
    ".github/**",
    ".claude/**",
    ".codex/**",
    "**/.env*",
    "**/AGENTS.md",
    "**/CLAUDE.md",
    "**/skills/**",
    "scripts/*merge*",
    "src/priv/github_guard/**",
    "src/lib/aiur/agent_runner/*prompt*",
    "src/lib/aiur/prompt_builder*"
  ]

  @doc "The agent-review settings when `reviewer: agent` is configured, else `nil` (a human reviews)."
  @spec agent_review(map()) :: %{fix_up_to_priority: pos_integer(), always_human_paths: [String.t()]} | nil
  def agent_review(%{review_policy: %{"reviewer" => "agent"} = policy}) do
    %{
      fix_up_to_priority: Map.get(policy, "agent_review_fix_up_to_priority", @default_fix_up_to_priority),
      always_human_paths: Map.get(policy, "always_human_paths", @default_always_human_paths)
    }
  end

  def agent_review(_policy), do: nil

  @doc "The `Reviewed head:` SHA under the PR body's `## Agent review` heading, or nil."
  @spec reviewed_head(String.t() | nil) :: String.t() | nil
  def reviewed_head(body) when is_binary(body) do
    with [_, section] <- Regex.run(~r/^\#{2,6}\s+Agent review\s*$(.*?)(?=^\#{1,6}\s|\z)/msi, body),
         [_, sha] <- Regex.run(~r/^\s*Reviewed head:\s*`?([0-9a-fA-F]{40})`?\s*$/m, section),
         do: sha,
         else: (_ -> nil)
  end

  def reviewed_head(_body), do: nil

  @doc "Reports missing evidence for an agent review tied to a particular PR head."
  @spec evidence_error(map(), String.t(), [map()]) :: String.t() | nil
  def evidence_error(pr, head, reviews) do
    case reviewed_head(pr["body"]) do
      sha when is_binary(sha) ->
        if String.downcase(sha) == String.downcase(head), do: missing_review(pr, head, reviews), else: stale_review_body()

      _ ->
        stale_review_body()
    end
  end

  defp stale_review_body, do: "the `## Agent review` block's `Reviewed head:` is missing or stale"

  defp missing_review(pr, head, reviews) do
    author = get_in(pr, ["user", "login"])

    daemon = Aiur.GitHub.Config.daemon_account()

    if not Enum.any?(reviews, &worker_review_at?(&1, head, author, daemon)), do: "no current-head `Agent review at #{head}` from the PR author or configured daemon identity"
  end

  defp worker_review_at?(review, head, author, daemon) do
    reviewer = review["user"] || %{}
    trusted_actor = is_binary(reviewer["login"]) and reviewer["login"] in [author, daemon]

    trusted_actor and review["state"] == "COMMENTED" and review["commit_id"] == head and
      review_body_at?(review["body"], head)
  end

  @doc false
  @spec previous_reviewed_head(map(), String.t(), [map()]) :: String.t() | nil
  def previous_reviewed_head(pr, head, reviews) do
    author = get_in(pr, ["user", "login"])

    reviews
    |> Enum.reverse()
    |> Enum.find_value(fn review ->
      oid = review["commit_id"]
      if is_binary(oid) and worker_review_at?(review, oid, author, Aiur.GitHub.Config.daemon_account()), do: oid
    end)
    |> case do
      ^head -> nil
      previous -> previous
    end
  end

  @doc false
  @spec review_body_at?(term(), String.t()) :: boolean()
  def review_body_at?(body, head) when is_binary(body) do
    [first_line | _] = String.split(body, ["\r\n", "\n"], parts: 2)
    first_line == "Agent review at #{head}"
  end

  def review_body_at?(_body, _head), do: false

  @spec current_agent_review() :: map() | nil
  def current_agent_review do
    case Aiur.Config.settings() do
      {:ok, settings} -> agent_review(settings.merge_policy)
      {:error, _} -> nil
    end
  end
end
