defmodule Aiur.GitHub.TicketIntakeTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.TicketIntake

  @proposal %{repository: "team/core", title: "Repair archive retries", body: "Retries stall at upload.", labels: ["needs-triage"], paths: ["src/archive.ts"]}
  @cross_repo %{repository: "team/storage", number: 42, state: "open", in_work: true, machine: "build-host", pr: 51, labels: ["agent:in-progress"]}

  test "the host cannot create until it has reviewed the proposal, even with no matches" do
    opts = opts([])
    assert {:error, {:intake_refused, "find_required", %{matches: []}}} = TicketIntake.run(:create, @proposal, opts)
    assert {:ok, %{receipt: receipt}} = TicketIntake.run(:find, @proposal, opts)
    assert {:ok, %{reason: "no match"}} = TicketIntake.run(:create, @proposal, Keyword.put(opts, :receipt, receipt))
  end

  test "request data cannot select the proposal repository or change the reviewed paths" do
    params = %{
      "repository" => "unconfigured/other",
      "title" => @proposal.title,
      "body" => @proposal.body,
      "labels" => @proposal.labels,
      "paths" => @proposal.paths,
      "operation" => "find"
    }

    opts = opts([])
    assert {:ok, %{receipt: receipt}} = TicketIntake.run_request(params, "TEAM/Core", opts)
    create = Map.merge(params, %{"operation" => "create", "receipt" => receipt})
    assert {:ok, %{reason: "no match"}} = TicketIntake.run_request(create, "team/core", opts)

    assert {:error, {:intake_refused, "matches_changed", _}} =
             TicketIntake.run_request(%{create | "paths" => ["src/alternate.ts"]}, "team/core", opts)
  end

  test "a new match invalidates the receipt and distinct work requires a reason" do
    assert {:ok, %{receipt: previous}} = TicketIntake.run(:find, @proposal, opts([]))
    opts = Keyword.put(opts([@cross_repo]), :receipt, previous)
    assert {:error, {:intake_refused, "matches_changed", %{matches: [@cross_repo], receipt: current}}} = TicketIntake.run(:create, @proposal, opts)
    assert {:error, {:intake_refused, "reason_required", _}} = TicketIntake.run(:create, @proposal, Keyword.merge(opts, receipt: current, reason: "no match"))

    assert {:ok, %{reason: "Archive upload fails before storage retries"}} =
             TicketIntake.run(:create, @proposal, Keyword.merge(opts, receipt: current, reason: "Archive upload fails before storage retries"))
  end

  test "an update selects the repository and issue number together" do
    local = %{@cross_repo | repository: "team/core"}
    opts = opts([@cross_repo, local])
    assert {:ok, %{matches: [^local, @cross_repo], receipt: receipt}} = TicketIntake.run(:find, @proposal, opts)
    opts = Keyword.put(opts, :receipt, receipt)
    assert {:error, {:intake_refused, "target_not_matched", _}} = TicketIntake.run(:update, @proposal, Keyword.put(opts, :target, {"team/other", 42}))
    assert {:ok, @cross_repo} = TicketIntake.run(:update, @proposal, Keyword.put(opts, :target, {"team/storage", 42}))
  end

  test "a review receipt cannot be reused for a different proposal or actor" do
    opts = opts([])
    assert {:ok, %{receipt: receipt}} = TicketIntake.run(:find, @proposal, opts)
    opts = Keyword.put(opts, :receipt, receipt)
    assert {:error, {:intake_refused, "matches_changed", _}} = TicketIntake.run(:create, %{@proposal | paths: []}, opts)
    assert {:error, {:intake_refused, "matches_changed", _}} = TicketIntake.run(:create, @proposal, Keyword.put(opts, :actor, "another-actor"))
  end

  test "an unavailable lookup cannot authorize a write" do
    opts =
      Keyword.merge(opts([]),
        lookup: fn _ -> {:error, :snapshot_unavailable} end,
        create: fn _, _ -> flunk("attempted to create from incomplete overlap evidence") end
      )

    assert {:error, {:lookup_unavailable, :snapshot_unavailable}} = TicketIntake.run(:create, @proposal, opts)
  end

  test "the reviewed explanation is persisted with the new GitHub issue" do
    request = fn %{method: :post, url: url, body: body} ->
      assert url == "https://api.github.com/repos/team/core/issues"
      assert body["labels"] == @proposal.labels
      assert body["body"] == "## Planned paths\n\n- `src/archive.ts`\n\n" <> @proposal.body <> "\n\n## Creation review\n\nLinux stalls before the retry stage"
      {:ok, %{status: 201, body: %{"number" => 95, "html_url" => "https://github.com/team/core/issues/95"}}}
    end

    opts = opts([@cross_repo]) |> Keyword.delete(:create) |> Keyword.merge(token: "fixture-token", request_fun: request)
    assert {:ok, %{receipt: receipt}} = TicketIntake.run(:find, @proposal, opts)
    opts = Keyword.merge(opts, receipt: receipt, reason: "Linux stalls before the retry stage")
    assert {:ok, %{"number" => 95}} = TicketIntake.run(:create, @proposal, opts)
  end

  defp opts(matches) do
    [
      signing_key: "ticket-intake-fixture-key",
      actor: "worker:team/core#19",
      lookup: fn _proposal -> {:ok, matches} end,
      create: fn @proposal, reason -> {:ok, %{reason: reason}} end,
      update: fn candidate, @proposal -> {:ok, candidate} end
    ]
  end
end
