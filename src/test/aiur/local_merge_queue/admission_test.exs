defmodule Aiur.LocalMergeQueue.AdmissionTest do
  use ExUnit.Case, async: true

  alias Aiur.LocalMergeQueue.Admission

  @head String.duplicate("a", 40)
  @base String.duplicate("b", 40)

  @tag :tmp_dir
  test "live admission accepts an approved private Free-plan PR using Contents and Metadata access", %{tmp_dir: dir} do
    plan_limit = %{"message" => "Upgrade to GitHub Pro or make this repository public to enable this feature."}
    opts = opts(dir, {403, plan_limit}, @head)

    assert {:ok, %{head: @head, base_sha: @base, required: []}} = Admission.read(%{number: 1, head: @head}, settings(), opts)
  end

  @tag :tmp_dir
  test "ordinary permission denial and a stale approval both hold admission", %{tmp_dir: dir} do
    observation = %{number: 1, head: @head}
    forbidden = %{"message" => "Resource not accessible by integration"}

    assert {:error, _} = Admission.read(observation, settings(), opts(dir, {403, forbidden}, @head))
    assert :hold = Admission.read(observation, settings(), opts(dir, {200, []}, @base))
  end

  @tag :tmp_dir
  test "a tracked PR still in progress never requests live merge facts", %{tmp_dir: dir} do
    opts =
      opts(dir, {200, []}, @head)
      |> Keyword.put(:ticket_state_fun, fn issue, _opts ->
        assert issue == "123"
        {:ok, "in-progress"}
      end)
      |> Keyword.put(:policy_api, fn _, _, _ -> flunk("held PR requested live facts") end)

    observation = %{number: 1, head: @head, rest: %{"head" => %{"ref" => "aiur/123-test", "repo" => %{"full_name" => "owner/game"}}}}
    assert :hold = Admission.read(observation, settings(), opts)
  end

  @tag :tmp_dir
  test "paginated live facts stop at the per-admission request limit", %{tmp_dir: dir} do
    count = :atomics.new(1, [])

    opts =
      opts(dir, {200, []}, @head)
      |> Keyword.put(:request_fun, fn request ->
        :atomics.add(count, 1, 1)

        case URI.parse(request.url).path do
          "/repos/owner/game/pulls/1/files" -> response({200, List.duplicate(%{"filename" => "game"}, 100)})
          _ -> respond(request, {200, []}, @head)
        end
      end)

    assert {:error, :local_merge_admission_budget} = Admission.read(%{number: 1, head: @head}, settings(), opts)
    assert :atomics.get(count, 1) == 16
  end

  defp opts(dir, rules, approved_head) do
    [
      token: "test",
      journal_path: Path.join(dir, "journal.json"),
      operational_fun: fn -> true end,
      request_fun: fn request -> respond(request, rules, approved_head) end
    ]
  end

  defp settings do
    %{
      tracker: %{kind: "github", base_branch: "main", github: %{repo: "owner/game"}},
      merge_policy: %{ci: "external", local_queue: %{}, full_ci_labels: [], full_ci_paths: [], attribution_scan: false}
    }
  end

  defp respond(%{method: :post, url: url}, _rules, _approval) do
    assert URI.parse(url).path == "/graphql"

    response({200, %{"data" => %{"repository" => %{"pullRequest" => checks()}}}})
  end

  defp respond(%{method: :get, url: url}, rules, approved_head) do
    result =
      case URI.parse(url).path do
        "/repos/owner/game/pulls/1" -> {200, pull_request()}
        "/repos/owner/game/pulls/1/reviews" -> {200, [review(approved_head)]}
        "/repos/owner/game/pulls/1/files" -> {200, [%{"filename" => "game"}]}
        "/repos/owner/game/branches/main" -> {200, %{"protected" => false, "commit" => %{"sha" => @base}}}
        "/repos/owner/game/rules/branches/main" -> rules
      end

    response(result)
  end

  defp response({status, body}), do: {:ok, %{status: status, body: body}}

  defp pull_request do
    %{
      "head" => %{"sha" => @head},
      "base" => %{"ref" => "main"},
      "draft" => false,
      "state" => "open",
      "title" => "Improve game",
      "body" => "",
      "labels" => [],
      "changed_files" => 1,
      "mergeable" => true
    }
  end

  defp checks do
    %{
      "headRefOid" => @head,
      "autoMergeRequest" => nil,
      "mergeQueueEntry" => nil,
      "commits" => %{"nodes" => [%{"commit" => %{"oid" => @head, "statusCheckRollup" => nil}}]},
      "closingIssuesReferences" => %{"nodes" => [], "pageInfo" => %{"hasNextPage" => false}}
    }
  end

  defp review(head) do
    %{"id" => 1, "user" => %{"id" => 2}, "state" => "APPROVED", "commit_id" => head, "submitted_at" => DateTime.to_iso8601(DateTime.utc_now())}
  end
end
