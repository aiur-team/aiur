defmodule Aiur.GitHub.IssueStateRetiredLabelsTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.{IssueState, ResourceStore}

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    previous_token = System.get_env("GITHUB_TOKEN")
    previous_cached_token = :persistent_term.get(@token_cache_key, :unset)
    :persistent_term.erase(@token_cache_key)
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", previous_token)

      case previous_cached_token do
        :unset -> :persistent_term.erase(@token_cache_key)
        token -> :persistent_term.put(@token_cache_key, token)
      end
    end)

    write_workflow_file!(Aiur.Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_label_prefix: "sym"
    )

    ResourceStore.reset()
    on_exit(&ResourceStore.reset/0)
    :ok
  end

  # A stateful fake GitHub: GET returns the live label set, POST adds, DELETE removes.
  defp fake_github(initial) do
    table = :ets.new(:retired_labels, [:set, :public])
    :ets.insert(table, {:labels, initial})

    fun = fn request ->
      current = :ets.lookup_element(table, :labels, 2)

      next =
        case request.method do
          :get -> current
          :post -> Enum.uniq(current ++ request.body["labels"])
          :delete -> List.delete(current, request.url |> String.split("/labels/") |> List.last() |> URI.decode())
        end

      :ets.insert(table, {:labels, next})
      body = if request.method == :get, do: %{"state" => "open", "labels" => Enum.map(next, &%{"name" => &1})}, else: Enum.map(next, &%{"name" => &1})
      {:ok, %{status: 200, body: body}}
    end

    {fun, fn -> :ets.lookup_element(table, :labels, 2) |> Enum.sort() end}
  end

  for {initial, target} <- [
        {["sym:rework", "sym:parked", "sym:body-fix"], "rework"},
        {["sym:todo", "sym:body-fix"], "in-progress"},
        {["sym:rework", "sym:body-fix"], "ci-wait"}
      ] do
    test "a state write to #{target} drops the retired body-fix label from #{inspect(initial)}" do
      {request_fun, labels} = fake_github(unquote(initial))
      assert :ok = IssueState.update_issue_state("42", unquote(target), request_fun: request_fun)
      refute "sym:body-fix" in labels.()
      assert "sym:#{unquote(target)}" in labels.()
      assert Enum.count(labels.(), &(&1 in ~w(sym:rework sym:in-progress sym:ci-wait sym:human-review))) == 1
    end
  end
end
