defmodule Aiur.PrMerge.Facts do
  @moduledoc false
  alias Aiur.PrMerge.{Checks, Client, Reviews, Rules}
  alias Aiur.{ReviewPolicy, ReviewPolicyRuntime, TicketBranch}

  @spec observe(function(), map(), pos_integer()) :: {:ok, map()} | {:error, String.t()}
  def observe(api, settings, number) do
    with {:ok, raw} <- api.("get", "repos/#{settings.tracker.github.repo}/pulls/#{number}", nil),
         {:ok, pr} <- normalize(raw, number),
         true <- pr.base == settings.tracker.base_branch or {:error, "PR base differs from tracker.base_branch"} do
      {:ok, pr}
    end
  end

  @spec read(function(), map(), pos_integer(), map()) :: {:ok, map()} | {:error, String.t()}
  def read(api, settings, number, user) do
    repo = settings.tracker.github.repo

    with {:ok, raw} <- api.("get", "repos/#{repo}/pulls/#{number}", nil),
         {:ok, pr} <- normalize(raw, number),
         true <- pr.base == settings.tracker.base_branch or {:error, "PR base differs from tracker.base_branch"},
         ticket <- raw |> ReviewPolicy.ticket_ref(repo) |> TicketBranch.ticket_id(),
         {:ok, checks} <- Checks.read(api, repo, number, pr.head, is_map(Map.get(settings.merge_policy, :review_policy))),
         {:ok, rules} <- branch_rules(api, settings, pr.base, user),
         {:ok, files} <- Client.pages(api, "repos/#{repo}/pulls/#{number}/files"),
         true <- length(files) == raw["changed_files"] or {:error, "incomplete changed paths"},
         {:ok, labels} <- ticket_labels(api, checks.tickets),
         {:ok, base_sha} <- base_sha(api, rules, repo, pr.base),
         linked <- linked_tickets(checks.tickets, repo),
         {:ok, policy} <- ReviewPolicyRuntime.for_pull_request(settings.merge_policy, ticket, linked, pr.number) do
      paths = Enum.flat_map(files, &Enum.reject([&1["filename"], &1["previous_filename"]], fn value -> value == nil end))
      facts = pr |> Map.merge(Checks.classify(checks.checks)) |> Map.merge(rules)

      {:ok,
       Map.merge(facts, %{
         approved: checks.approved,
         changes_requested: checks.changes_requested,
         ticket: ticket,
         landing: Map.get(checks, :landing),
         command_tickets: Enum.uniq(Enum.reject([ticket | linked], &is_nil/1)),
         review_policy: policy,
         review_evidence: if(policy.mode != "legacy", do: Reviews.policy_evidence(checks, settings.tracker.github)),
         operator_id: user["id"],
         full_ci: Aiur.MergePolicy.requires_full_ci?(labels ++ pr.labels, paths, settings.merge_policy),
         successful_checks: successful_checks(checks.checks),
         changed_files: files,
         tree_sha: Map.get(checks, :tree_sha),
         base_sha: base_sha
       })}
    else
      {:error, _reason} = error -> error
      _ -> {:error, "invalid PR facts"}
    end
  end

  defp successful_checks(checks) do
    checks
    |> Enum.filter(&(&1["conclusion"] == "SUCCESS" or &1["state"] == "SUCCESS"))
    |> Checks.classify()
    |> Map.fetch!(:passed)
  end

  defp branch_rules(api, settings, base, user) do
    repo = settings.tracker.github.repo
    if Aiur.LocalMergeQueue.enabled?(settings), do: Rules.read_for_local(api, repo, base), else: Rules.read(api, repo, base, user)
  end

  defp base_sha(_api, %{base_sha: sha}, _repo, _base), do: {:ok, sha}

  defp base_sha(api, _rules, repo, base) do
    case api.("get", "repos/#{repo}/git/ref/heads/#{URI.encode(base, &URI.char_unreserved?/1)}", nil) do
      {:ok, %{"object" => %{"sha" => sha}}} -> {:ok, sha}
      {:error, _} = error -> error
      _ -> {:error, "invalid base ref"}
    end
  end

  @spec merge_body(map()) :: map()
  def merge_body(pr), do: %{merge_method: "squash", sha: pr.head, commit_title: "#{pr.title} (##{pr.number})", commit_message: ""}

  defp linked_tickets(tickets, repo) do
    for issue <- tickets, same_repository?(issue, repo), is_integer(issue["number"]), do: to_string(issue["number"])
  end

  defp same_repository?(issue, repo) do
    case get_in(issue, ["repository", "nameWithOwner"]) do
      linked when is_binary(linked) -> String.downcase(linked) == String.downcase(repo)
      _ -> false
    end
  end

  defp normalize(raw, number) do
    case raw do
      %{"head" => %{"sha" => head}, "base" => %{"ref" => base}, "draft" => draft, "state" => state, "title" => title, "body" => body, "labels" => labels}
      when is_binary(head) and is_binary(base) and is_boolean(draft) and is_binary(title) and is_list(labels) ->
        {:ok,
         %{
           number: number,
           node_id: raw["node_id"],
           author_id: get_in(raw, ["user", "id"]),
           merged: raw["merged"] == true,
           merge_commit_sha: raw["merge_commit_sha"],
           merged_by: get_in(raw, ["merged_by", "login"]),
           merged_at: raw["merged_at"],
           base_sha: get_in(raw, ["base", "sha"]),
           head: head,
           base: base,
           draft: draft,
           state: String.upcase(state),
           title: title,
           body: to_string(body || ""),
           labels: Enum.map(labels, & &1["name"]),
           conflict: raw["mergeable"] == false
         }}

      _ ->
        {:error, "invalid PR observation"}
    end
  end

  defp ticket_labels(api, tickets) do
    Enum.reduce_while(tickets, {:ok, []}, fn ticket, {:ok, acc} ->
      repo = ticket["repository"]["nameWithOwner"]

      case api.("get", "repos/#{repo}/issues/#{ticket["number"]}", nil) do
        {:ok, %{"labels" => labels}} when is_list(labels) -> {:cont, {:ok, acc ++ Enum.map(labels, & &1["name"])}}
        {:error, _} = error -> {:halt, error}
        _ -> {:halt, {:error, "invalid linked ticket labels"}}
      end
    end)
  end
end
