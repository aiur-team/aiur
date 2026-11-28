defmodule Aiur.CiDispatchFixture do
  @moduledoc false
  @behaviour Aiur.Tracker.IssueTracker

  alias Aiur.Issue

  @report_file_env "AIUR_CI_DISPATCH_REPORT"
  alias Aiur.GitHub.DispatchAuthorization

  @impl true
  def fetch_candidate_issues, do: {:ok, authorized_issues()}

  @impl true
  def fetch_candidate_issues_conditional(cache), do: {:ok, authorized_issues(), cache}

  @impl true
  def fetch_issue_states_by_ids(["107"]), do: core_read_hold()

  def fetch_issue_states_by_ids(ids), do: {:ok, Enum.map(ids, &issue_by_id/1) |> Enum.reject(&is_nil/1)}

  @impl true
  def fetch_issue_states_by_ids_conditional(["107"], _cache), do: core_read_hold()

  def fetch_issue_states_by_ids_conditional(ids, cache), do: {:ok, Enum.map(ids, &issue_by_id/1) |> Enum.reject(&is_nil/1), cache}

  @impl true
  def fetch_issues_by_states(_states), do: {:ok, fixture_issues()}

  @impl true
  def fetch_issues_by_states(_states, _opts), do: {:ok, fixture_issues()}

  @impl true
  def open_issue_labels(_max_age_ms) do
    # #8264 case: every read stalls like a held GitHub budget, so any boot-path reader hangs boot.
    if Application.get_env(:aiur, :ci_dispatch_fixture_block_label_reads) do
      record("label_read_hold")
      Process.sleep(:infinity)
    end

    {:ok, %{}, System.system_time(:millisecond)}
  end

  def project_identity, do: "aiur-team/aiur"

  @impl true
  def hydrate_blocked_by(%Issue{identifier: "fixture#106"}) do
    record("blocker_hydration_hold")
    {:error, {:github, :local_hold, %{reason: :fixture_blocker_hydration}}}
  end

  def hydrate_blocked_by(%Issue{id: "108"}) do
    record("build_queue_blocker_hold")
    {:error, {:github, :local_hold, %{reason: :fixture_build_queue_blocker}}}
  end

  def hydrate_blocked_by(%Issue{identifier: "fixture#103"}), do: {:error, :cache_miss}

  def hydrate_blocked_by(%Issue{} = issue), do: {:ok, issue}

  @spec cached_blocked_by(Issue.t()) :: {:ok, Issue.t()} | {:error, :cache_miss}
  def cached_blocked_by(%Issue{id: "108"}), do: {:error, :cache_miss}
  def cached_blocked_by(%Issue{} = issue), do: {:ok, issue}

  @impl true
  def foreign_state_label?(labels), do: Enum.any?(labels, &String.starts_with?(&1, "other:"))

  @impl true
  def update_issue_state(identifier, state), do: record("state_write:#{identifier}:#{state}")

  @impl true
  def update_issue_state(identifier, state, _opts), do: update_issue_state(identifier, state)

  @impl true
  def add_label(_identifier, _label), do: :ok

  @impl true
  def remove_label(_identifier, _label), do: :ok

  @impl true
  def ensure_labels(_labels), do: :ok

  @impl true
  def create_comment(_identifier, _body), do: :ok

  @impl true
  def issue_closure(_identifier, _max_age), do: {:ok, %{open?: true, state_reason: nil}}

  @impl true
  def blocked_by(_identifier), do: {:ok, []}

  @impl true
  def config_module, do: Aiur.GitHub.Config

  @impl true
  def code_host, do: __MODULE__

  @spec ci_readiness() :: module()
  def ci_readiness, do: Aiur.GitHub.CiReadiness

  @impl true
  def fetch_classified_issue_comments(_identifier), do: {:ok, []}

  @impl true
  def ticket_pull_request(_identifier), do: {:ok, nil}

  @impl true
  def resolve_ticket_pull_request(_identifier, _opts), do: {:ok, nil}

  @spec fetch_classified_pr_review_comments(binary()) :: {:ok, []}
  def fetch_classified_pr_review_comments(_identifier), do: {:ok, []}

  @spec fetch_classified_pr_reviews(binary()) :: {:ok, []}
  def fetch_classified_pr_reviews(_identifier), do: {:ok, []}

  @spec fetch_unaddressed_pr_review_thread_comments(binary()) :: {:ok, []}
  def fetch_unaddressed_pr_review_thread_comments(_identifier), do: {:ok, []}

  @spec fetch_open_pull_request_for_branch(binary()) :: {:ok, nil}
  def fetch_open_pull_request_for_branch(_identifier), do: {:ok, nil}

  @spec fetch_open_pull_requests_for_branch(binary()) :: {:ok, []}
  def fetch_open_pull_requests_for_branch(_identifier), do: {:ok, []}

  @spec optimistic_blocker(binary(), pos_integer()) :: {:ok, nil}
  def optimistic_blocker(_identifier, _number), do: {:ok, nil}

  @spec optimistic_blocker(binary(), pos_integer(), keyword()) :: {:ok, nil}
  def optimistic_blocker(_identifier, _number, _opts), do: {:ok, nil}

  @spec record_core_hold() :: :ok
  def record_core_hold, do: record("core_read_hold")

  defp core_read_hold do
    record_core_hold()
    {:error, {:github, :local_hold, %{reason: :fixture_core_read}}}
  end

  defp issues, do: fixture_issues()

  defp authorized_issues do
    Enum.map(issues(), fn
      %Issue{id: "105"} = issue -> authorize_single_account_case(issue)
      issue -> issue
    end)
  end

  defp authorize_single_account_case(issue) do
    DispatchAuthorization.authorize(issue, "aiur-team", "aiur", "agent",
      token: "fixture-token",
      daemon_account: Aiur.GitHub.Config.daemon_account(),
      bot_account: Aiur.GitHub.Config.bot_account(),
      request_fun: fn _request ->
        {:ok,
         %{
           status: 200,
           body: [
             %{
               "id" => 1,
               "event" => "labeled",
               "label" => %{"name" => "agent:todo"},
               "actor" => %{"login" => "operator"},
               "created_at" => DateTime.to_iso8601(DateTime.utc_now())
             }
           ]
         }}
      end
    )
  end

  defp fixture_issues do
    [
      issue("101", "open-blocker", [blocker("301", "in-progress")]),
      issue("102", "closed-blocker", [blocker("302", "done")]),
      issue("103", "cache-miss", [%{id: "303", identifier: "fixture#303"}]),
      foreign_todo(),
      issue("105", "runnable", []),
      issue("106", "blocker-hydration-budget-hold", []),
      issue("107", "core-read-budget-hold", [])
    ]
  end

  defp foreign_todo do
    issue = issue("104", "foreign-active-label", [])
    labels = ["build-lane:ci-fixture", "other:todo"]
    %{issue | state_labels: ["other:todo"], labels: labels}
  end

  defp issue_by_id(id), do: Enum.find(fixture_issues(), &(&1.id == to_string(id)))

  defp issue(id, name, blockers, extra_labels \\ []) do
    labels = ["agent:todo"] ++ extra_labels

    %Issue{
      id: id,
      identifier: "fixture##{id}",
      title: "CI dispatch fixture #{name}",
      description: "",
      priority: 2,
      state: "todo",
      state_labels: labels,
      labels: labels,
      blocked_by: blockers
    }
  end

  defp blocker(id, state), do: %{id: id, identifier: "fixture##{id}", state: state, labels: ["agent:#{state}"]}

  @spec record(binary()) :: :ok
  def record(value) do
    case System.get_env(@report_file_env) do
      path when is_binary(path) and path != "" ->
        File.mkdir_p!(Path.dirname(path))
        File.write!(path, value <> "\n", [:append])

      _ ->
        :ok
    end

    case Application.get_env(:aiur, :ci_dispatch_fixture_owner) do
      owner when is_pid(owner) -> send(owner, {:ci_dispatch_fixture_recorded, value})
      _ -> :ok
    end

    :ok
  end
end

defmodule Aiur.CiDispatchFixture.CoreHold do
  @moduledoc false

  @spec read(term()) :: {:error, {:github, :local_hold, %{reason: :fixture_core_read}}}
  def read(_request) do
    Aiur.CiDispatchFixture.record_core_hold()
    {:error, {:github, :local_hold, %{reason: :fixture_core_read}}}
  end
end
