defmodule Aiur.PrMerge.Gate do
  @moduledoc false
  @attribution ["co-authored-by: claude", "generated with [claude", "claude-session", "claude.ai/code/session"]

  @spec refusals(map(), map(), map()) :: [String.t()]
  def refusals(pr, policy, opts) do
    []
    |> reject(pr.head != opts.reviewed_sha, "head moved: reviewed #{opts.reviewed_sha}, current #{pr.head}")
    |> reject(pr.draft, "draft PR")
    |> reject(pr.state != "OPEN", "PR is not open")
    |> reject(pr.conflict, "conflict")
    |> Kernel.++(review_refusals(pr, opts))
    |> reject(unverified_worker_handoff?(pr, opts), "worker handoff at current head required")
    |> reject(unsafe_review_queue?(pr), "required review needs a GitHub approval rule with stale-review dismissal on queued branches")
    |> reject(Map.get(pr, :changes_requested, false), "changes requested by reviewer")
    |> reject(opts.approve_body != nil and Map.get(opts, :identity_mode) != "single_account" and not distinct_author?(pr), "approval requires a known PR author distinct from operator")
    |> Kernel.++(Enum.map(pr.failed, &"CI failed: #{&1}"))
    |> Kernel.++(Enum.map(opts.inherited, &"inherited failure not verified by base watcher: #{&1}"))
    |> Kernel.++(pending_refusals(pr, policy))
    |> Kernel.++(attribution(pr, policy))
  end

  @spec pending(map()) :: [String.t()]
  def pending(pr), do: Enum.uniq(pr.required -- pr.passed)

  defp distinct_author?(pr) do
    author = Map.get(pr, :author_id)
    operator = Map.get(pr, :operator_id)
    is_integer(author) and is_integer(operator) and author != operator
  end

  defp approval_satisfied?(_pr, %{identity_mode: "single_account"}), do: true
  defp approval_satisfied?(pr, _opts), do: pr.approved

  defp review_refusals(%{review_policy: %{mode: mode} = policy} = pr, _opts) when mode in ["required", "off"],
    do: Aiur.ReviewPolicy.refusals(pr, policy)

  defp review_refusals(pr, opts),
    do: if(approval_satisfied?(pr, opts), do: [], else: ["approval at current head required"])

  defp unsafe_review_queue?(%{review_policy: %{mode: "required"}, merge_queue: true, native_review_required: false}), do: true
  defp unsafe_review_queue?(_pr), do: false

  defp unverified_worker_handoff?(%{review_policy: %{mode: "off"}}, opts), do: Map.get(opts, :worker_handoff_verified?) != true
  defp unverified_worker_handoff?(_pr, _opts), do: false

  defp pending_refusals(%{review_policy: %{mode: mode}} = pr, _policy) when mode in ["required", "off"],
    do: Enum.map(pending(pr), &"required check has not passed: #{&1}")

  defp pending_refusals(pr, policy) do
    if pending(pr) == [] do
      []
    else
      []
      |> reject(policy.ci != "pending_ok", "waiting for CI (policy ci=#{policy.ci})")
      |> reject(pr.full_ci, "full CI required (labels or changed paths)")
      |> Kernel.++(evidence(pr, policy))
    end
  end

  defp evidence(pr, %{ci: "pending_ok"} = policy) do
    with true <- policy.local_tests != "none" and policy.main_watch.enabled,
         {:ok, evidence} <- Aiur.LocalTestEvidence.parse(pr.body),
         :ok <- Aiur.LocalTestEvidence.validate(evidence, policy.local_tests, pr.head) do
      []
    else
      _ -> ["no local-test evidence for #{pr.head}; wait for CI"]
    end
  end

  defp evidence(_pr, _policy), do: []

  defp attribution(pr, %{attribution_scan: true}) do
    text = String.downcase(pr.title <> "\n" <> pr.body)
    for pattern <- @attribution, String.contains?(text, pattern), do: "attribution scan: #{pattern}"
  end

  defp attribution(_pr, _policy), do: []
  defp reject(reasons, true, reason), do: reasons ++ [reason]
  defp reject(reasons, false, _reason), do: reasons
end
