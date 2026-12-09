defmodule Aiur.LandingWatch.ExemptReview do
  @moduledoc false

  alias Aiur.PrMerge.{Facts, Reviews}
  alias Aiur.ReviewPolicyRuntime

  @spec action(String.t(), map(), map(), map(), function(), (-> {:ok, function()} | {:error, term()})) :: {:ok, String.t()} | {:error, term()}
  def action(
        "withdraw",
        %{refusals: ["human approval at current head required"], blockingCommands: [], armed: false, customChecks: false, queued: queued?},
        %{review_policy: %{mode: "required", source: "repository"}, merge_queue: true, native_review_required: true, required: [_ | _]} = pr,
        %{merge_policy: %{review_policy: %{"exempt_classes" => [_ | _] = classes, "exempt_reviewer" => reviewer}}} = settings,
        api,
        reviewer_api
      ) do
    with true <- pr.required -- pr.successful_checks == [],
         {:ok, class} when class in ["docs", "tests", "quarantine"] <- ReviewPolicyRuntime.exempt_class(pr.changed_files, classes),
         :ok <- distinct_reviewer(reviewer, settings.tracker.github),
         true <- regular_files?(pr, settings.tracker.github.repo, api) do
      apply_class(class, pr, settings, api, reviewer_api, reviewer, queued?)
    else
      false -> {:ok, "withdraw"}
      {:ok, _} -> {:ok, "withdraw"}
      {:error, _} = error -> error
    end
  end

  def action(action, _signals, _pr, _settings, _api, _reviewer_api), do: {:ok, action}

  defp distinct_reviewer(reviewer, github) do
    reserved = [github.bot_account | github.human_mergers] |> Enum.filter(&is_binary/1) |> Enum.map(&String.downcase/1)
    if String.downcase(reviewer) in reserved, do: {:error, "automatic reviewer must be a dedicated machine user"}, else: :ok
  end

  # The PR file listing omits modes. Check the immutable head tree only for
  # otherwise eligible candidates, and bind every listed file to its blob.
  defp regular_files?(%{tree_sha: sha, changed_files: files}, repo, api) when is_binary(sha) do
    with true <- Enum.all?(files, &(&1["status"] in ["added", "modified"])),
         {:ok, %{"sha" => ^sha, "truncated" => false, "tree" => entries}} when is_list(entries) <-
           api.("get", "repos/#{repo}/git/trees/#{sha}?recursive=1", nil) do
      regular = for %{"type" => "blob", "mode" => "100644", "path" => path, "sha" => blob} <- entries, into: %{}, do: {path, blob}
      Enum.all?(files, fn file -> is_binary(file["sha"]) and regular[file["filename"]] == file["sha"] end)
    else
      _ -> false
    end
  end

  defp regular_files?(_pr, _repo, _api), do: false

  defp same_head(pr, settings, api) do
    case Facts.observe(api, settings, pr.number) do
      {:ok, %{head: head, base_sha: base, state: "OPEN", draft: false, conflict: false}} when head == pr.head and base == pr.base_sha -> :ok
      {:error, _} = error -> error
      {:ok, _} -> {:error, "PR base, head, or readiness changed during automatic review"}
    end
  end

  defp apply_class(class, pr, settings, api, reviewer_api, reviewer, queued?) do
    body = "Aiur automatic review: #{class} at #{pr.head}"
    approved? = Enum.any?(pr.review_evidence.standing, &automatic_review?(&1, reviewer, pr, body))

    cond do
      approved? -> with :ok <- same_head(pr, settings, api), do: {:ok, if(queued?, do: "leave", else: "enqueue")}
      queued? -> {:ok, "withdraw"}
      true -> approve(pr, settings, api, reviewer_api, reviewer, body)
    end
  end

  defp approve(pr, settings, api, reviewer_api, reviewer, body) do
    repo = settings.tracker.github.repo

    with {:ok, reviewer_api} <- reviewer_api.(),
         {:ok, user} <- reviewer_api.("get", "user", nil),
         true <- reviewer?(user, reviewer, pr.author_id),
         :ok <- same_head(pr, settings, api),
         {:ok, review} <- reviewer_api.("post", "repos/#{repo}/pulls/#{pr.number}/reviews", %{event: "APPROVE", commit_id: pr.head, body: body}),
         true <- automatic_review?(review, reviewer, pr, body),
         {:ok, %{changes_requested: false, standing: standing}} <- Reviews.read(api, repo, pr.number, pr.head, true),
         true <- Enum.any?(standing, &automatic_review?(&1, reviewer, pr, body)),
         :ok <- same_head(pr, settings, api) do
      {:ok, "enqueue"}
    else
      {:error, _} = error -> error
      _ -> {:error, "GitHub did not confirm automatic review by the configured reviewer"}
    end
  end

  defp automatic_review?(%{"state" => "APPROVED", "commit_id" => head, "body" => body, "user" => user}, reviewer, %{head: head, author_id: author}, body),
    do: reviewer?(user, reviewer, author)

  defp automatic_review?(_, _, _, _), do: false

  defp reviewer?(%{"id" => id, "login" => login, "type" => "User"}, reviewer, author)
       when is_integer(id) and is_integer(author) and id != author and is_binary(login),
       do: String.downcase(login) == String.downcase(reviewer)

  defp reviewer?(_, _, _), do: false
end
