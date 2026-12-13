defmodule Aiur.GitHub.TicketIntakeUpdateTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.{AgentCache, AgentMarker, TicketIntakeUpdate}

  @target %{repository: "team/storage", number: 42}
  @proposal %{repository: "team/core", title: "Report another stalled upload", body: "Observed on the Linux runner.", labels: [], paths: ["src/upload.ts"]}
  @issue_url "https://github.com/team/storage/issues/42"
  @comment_url @issue_url <> "#issuecomment-31"
  @source_url "https://github.com/team/core/issues/9"

  test "links the cross-repo comment and body section, and recovers a failed body write" do
    issue = %{"number" => 42, "html_url" => @issue_url, "body" => "Existing description"}
    state = start_supervised!({Agent, fn -> %{issue: issue, comments: [], fail_patch: true} end})
    dir = Aiur.TestSupport.tmp_root!("ticket-intake-edit-receipt")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)

    request = fn
      %{method: :patch, body: %{"body" => body}} = payload ->
        now = DateTime.utc_now() |> DateTime.to_iso8601()
        assert AgentCache.issue_edit_authored?(@target.repository, "42", body, now, state_dir: dir)
        refute AgentCache.issue_edit_authored?(@target.repository, "42", body <> "\nOperator correction.", now, state_dir: dir)
        request(state, payload)

      payload ->
        request(state, payload)
    end

    opts = [token: "fixture-token", source_url: @source_url, request_fun: request, state_dir: dir]

    assert {:error, :fixture_patch_failed} = TicketIntakeUpdate.update(@target, @proposal, opts)
    assert {:ok, %{number: 42, url: @issue_url, comment_url: @comment_url}} = TicketIntakeUpdate.update(@target, @proposal, opts)
    assert {:ok, %{number: 42, url: @issue_url, comment_url: @comment_url}} = TicketIntakeUpdate.update(@target, @proposal, opts)

    assert %{issue: %{"body" => updated}, comments: [%{"body" => comment}]} = Agent.get(state, & &1)
    assert updated =~ "Existing description\n\n## Ticket intake update"
    assert updated =~ "- `src/upload.ts`"
    assert updated =~ "[Discussion](#{@comment_url})"
    assert comment =~ "[Originating ticket](#{@source_url})"
    assert comment =~ "- `src/upload.ts`"
    assert comment =~ AgentMarker.intake_notice()
    assert [_, _] = String.split(updated, "## Ticket intake update")
  end

  defp request(state, %{method: method, url: url} = request) do
    assert %URI{path: path} = URI.parse(url)
    Agent.get_and_update(state, &respond(&1, {method, path}, request))
  end

  defp respond(state, {:get, "/repos/team/storage/issues/42"}, _request), do: {ok(state.issue), state}
  defp respond(state, {:get, "/repos/team/storage/issues/42/comments"}, _request), do: {ok(state.comments), state}

  defp respond(state, {:post, "/repos/team/storage/issues/42/comments"}, %{body: %{"body" => body}}) do
    comment = %{"id" => 31, "html_url" => @comment_url, "body" => body}
    {{:ok, %{status: 201, body: comment}}, %{state | comments: [comment | state.comments]}}
  end

  defp respond(%{fail_patch: true} = state, {:patch, "/repos/team/storage/issues/42"}, _request),
    do: {{:error, :fixture_patch_failed}, %{state | fail_patch: false}}

  defp respond(state, {:patch, "/repos/team/storage/issues/42"}, %{body: %{"body" => body}}) do
    updated = %{state.issue | "body" => body}
    {ok(updated), %{state | issue: updated}}
  end

  defp ok(body), do: {:ok, %{status: 200, headers: [], body: body}}
end
