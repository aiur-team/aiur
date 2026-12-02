defmodule BackendConsumerTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.WorkflowFile
  alias Aiur.Events.{EventCounter, Journal, TopicExchange}
  alias Aiur.GitHub.IssueReader
  alias Aiur.Linear.Backend
  alias Aiur.{Issue, TrackerIdentity}

  @workflow Path.expand("../fixtures/workflow.yml", __DIR__)

  test "workflow files load by explicit path without the Aiur application" do
    refute Code.ensure_loaded?(Aiur.Application)
    refute Code.ensure_loaded?(Aiur.Config)

    assert {:ok, workflow} = WorkflowFile.load(@workflow)
    assert workflow.config["tracker"]["active_states"] == ["Todo"]
    assert workflow.config["hooks"] == %{"before_run" => "true"}
    assert workflow.prompt_template == "Work on {{ issue.identifier }}."

    assert {:error, {:missing_hooks_file, path, :enoent}} =
             WorkflowFile.parse_config("hooks_file: absent.yml", @workflow)

    assert path == Path.join(Path.dirname(@workflow), "absent.yml")
  end

  test "GitHub issue reads use an explicit repository and caller-owned transport" do
    {:ok, workflow} = WorkflowFile.load(@workflow)
    github = workflow.config["tracker"]["github"]
    [owner, repo] = String.split(github["repo"], "/")

    request = fn
      %{
        method: :get,
        url: "https://api.github.com/repos/example/project/issues/42",
        token: "fixture",
        caller: "issue_by_id"
      } ->
        {:ok,
         %{
           status: 200,
           headers: %{"etag" => ["revision-42"]},
           body: %{
             "number" => 42,
             "node_id" => "I_42",
             "state" => "open",
             "labels" => [%{"name" => "agent:todo"}, %{"name" => "agent:paused"}],
             "title" => "GitHub fixture"
           }
         }}

      %{url: "https://api.github.com/repos/example/project/issues/99"} ->
        {:ok, %{status: 404}}
    end

    issue_context = %{
      owner: owner,
      repo: repo,
      prefix: github["label_prefix"],
      configured_repo: {:ok, {owner, repo}},
      resolve_state_labels: fn states -> if "todo" in states, do: "todo" end
    }

    context = %{
      issue: issue_context,
      api_root: "https://api.github.com",
      token: "fixture",
      request: request
    }

    assert {:ok,
            [
              %Issue{
                id: "42",
                title: "GitHub fixture",
                state: "todo",
                paused: true,
                dispatch_revision: "revision-42",
                dispatch_authorized?: false,
                tracker_identity: %TrackerIdentity{status: :joinable, repository: "project"}
              }
            ]} =
             IssueReader.fetch_by_ids(["42", "99"], context)
  end

  test "Linear issues are requested and normalized with caller-supplied settings" do
    {:ok, workflow} = WorkflowFile.load(@workflow)
    tracker = workflow.config["tracker"]

    settings = %{
      project_slug: tracker["linear"]["project_slug"],
      api_key: "fixture",
      endpoint: "https://api.linear.app/graphql",
      assignee: nil
    }

    request = fn %{"query" => query, "variables" => variables}, headers ->
      assert query =~ "projectSlug"
      assert %{projectSlug: "demo", stateNames: ["Todo"]} = variables
      assert {"Authorization", "fixture"} in headers

      {:ok,
       %{
         status: 200,
         body: %{
           "data" => %{
             "issues" => %{
               "nodes" => [
                 %{
                   "id" => "linear-id",
                   "identifier" => "DEM-7",
                   "title" => "Linear fixture",
                   "state" => %{"name" => "Todo"}
                 }
               ],
               "pageInfo" => %{"hasNextPage" => false, "endCursor" => nil}
             }
           }
         }
       }}
    end

    assert {:ok,
            [%Issue{id: "linear-id", identifier: "DEM-7", state: "Todo", title: "Linear fixture"}]} =
             Backend.fetch_candidate_issues(settings, tracker["active_states"],
               request_fun: request
             )
  end

  @tag :tmp_dir
  test "events route by topic and replay from disk with a restart-safe ID", %{tmp_dir: dir} do
    exchange = start_supervised!({TopicExchange, []})
    assert :ok = TopicExchange.subscribe("ticket.*.changed", exchange)
    path = Path.join(dir, "event-id.json")
    counter = start_supervised!({EventCounter, name: nil, path: path, clock: fn -> 1 end})
    {:ok, id} = EventCounter.reserve_durable_id(counter)

    journal = Path.join(dir, "events.jsonl")
    record = %{"id" => id, "topic" => "ticket.42.changed"}
    assert :ok = Journal.prepare(dir, journal)
    assert :ok = Journal.append(journal, record)
    assert 0 == TopicExchange.publish("ticket.42.other", record, exchange)
    assert 1 == TopicExchange.publish(record["topic"], record, exchange)
    assert_received {:event, ^record}
    refute_received {:event, _}

    stop_supervised!(EventCounter)
    restarted = start_supervised!({EventCounter, name: nil, path: path, clock: fn -> 1 end})
    assert {:ok, next_id} = EventCounter.reserve_durable_id(restarted)
    assert next_id > id
    assert {:ok, [^record]} = Journal.replay(journal, fn body -> {:ok, body} end)
  end
end
