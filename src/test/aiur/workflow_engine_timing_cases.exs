Code.require_file("conversation/journal_support.exs", __DIR__)

defmodule Aiur.WorkflowEngineTimingCases do
  @moduledoc false

  defmacro __using__(_opts) do
    # Keep the timing cases in the same ExUnit module so they share its setup and helpers.
    # credo:disable-for-next-line Credo.Check.Refactor.LongQuoteBlocks
    quote location: :keep do
      alias Aiur.Config.Paths
      alias Aiur.Conversation.{HeadTable, History, Ingest, Ref, TestSupport}
      alias Aiur.Decision
      alias Aiur.DecisionStore
      alias Aiur.Events.Exchange
      alias Aiur.Project.Context
      alias Aiur.TestSupport.Isolation
      alias Aiur.WorkflowEngine

      defmodule RequestIdentity do
        def project_identity, do: Context.current_id() || "test/machine"
      end

      test "a gate records its cause and wait through the accepted Command verdict", ctx do
        Aiur.TestSupport.start_owned_endpoint!()
        assert :ok = Exchange.subscribe("ticket.801.workflow.#", ctx.exchange)
        assert {:ok, instance} = WorkflowEngine.start("mock-review", "801", ctx.engine)
        mock_id = complete(ctx.engine, current(instance, "mock"), %{"artifact" => "mock"})
        reconcile(ctx.engine)

        review = current(show(ctx.engine), "review")
        review_id = review["id"]
        entered = review["entered_at"]
        command = review["command_id"]

        assert_receive {:event,
                        %{
                          "attempt" => ^mock_id,
                          "duration_ms" => stage_ms,
                          topic: "ticket.801.workflow.stage.exited"
                        }},
                       1_000

        assert stage_ms >= 0

        assert_receive {:event,
                        %{
                          "attempt" => ^review_id,
                          "instance_id" => "801",
                          "cause" => "command_gate",
                          "at" => ^entered,
                          topic: "ticket.801.workflow.wait.started"
                        }},
                       1_000

        assert %{"observed_at" => observed, "lead_time_ms" => nil} =
                 running = workflow_http(:get, "/801/timing")

        assert %{
                 "cause" => "command_gate",
                 "started_at" => ^entered,
                 "ended_at" => nil,
                 "duration_ms" => open_ms
               } = timing_attempt(running, review_id)["wait"]

        assert open_ms == milliseconds_between(entered, observed)

        action = answer_gate(ctx.store, review, "request_changes", "Try a different mock")
        assert {:ok, decision} = DecisionStore.get(command, ctx.store)

        accepted =
          decision
          |> Decision.active_answer()
          |> Map.fetch!(:accepted_at)
          |> DateTime.to_iso8601()

        waited = milliseconds_between(entered, accepted)
        reconcile(ctx.engine)

        assert_receive {:event,
                        %{
                          "attempt" => ^review_id,
                          "cause" => "command_gate",
                          "duration_ms" => ^waited,
                          "at" => ^accepted,
                          "action_id" => ^action,
                          topic: "ticket.801.workflow.wait.ended"
                        }},
                       1_000

        assert_receive {:event,
                        %{
                          "attempt" => ^review_id,
                          "round" => 1,
                          "status" => "returned",
                          topic: "ticket.801.workflow.review.round"
                        }},
                       1_000

        assert %{
                 "wait" => %{
                   "cause" => "command_gate",
                   "command_id" => ^command,
                   "ended_at" => ^accepted,
                   "duration_ms" => ^waited
                 }
               } =
                 :get |> workflow_http("/801/timing") |> timing_attempt(review_id)

        # The pre-timing engine saved the transition and action but had no verdict timestamp.
        assert :ok = stop_supervised(WorkflowEngine)
        [path] = Path.wildcard(Path.join(ctx.opts[:root], "*.json"))
        persisted = path |> File.read!() |> Jason.decode!()

        legacy =
          update_in(persisted["attempts"], fn attempts ->
            Enum.map(attempts, &Map.delete(&1, "wait_ended_at"))
          end)

        File.write!(path, Jason.encode!(legacy))
        start_supervised!({WorkflowEngine, ctx.opts})

        assert %{"wait" => %{"action_id" => ^action, "ended_at" => nil, "duration_ms" => nil}} =
                 :get |> workflow_http("/801/timing") |> timing_attempt(review_id)
      end

      test "lead time uses the original conversation time and interpretation edits preserve the source",
           ctx do
        start_supervised!(HeadTable)
        Aiur.TestSupport.start_owned_endpoint!()
        journal = TestSupport.setup(ctx)
        separate_conversation_roots(journal.root)
        original = "Please put a new mock in production."
        occurred = DateTime.add(journal.now, -3600, :second)
        request_at = DateTime.to_iso8601(occurred)

        assert :ok =
                 Ingest.append(journal.ref, TestSupport.source(), [
                   %{role: "user", body: original, msg_id: "request-1", timestamp: occurred}
                 ])

        assert :ok = TestSupport.flush(journal.ref)
        id = Ref.conversation_id(journal.ref)
        ref = %{"conversation_id" => id, "pos" => 1}

        assert {:ok, %{entries: [%{pos: 1, body: ^original}]}} =
                 History.list_entries(id, around: 1, limit: 1, principal: :internal)

        File.write!(
          Path.join(ctx.definitions, "publish.yaml"),
          "version: 1\nid: publish\nstages: [{id: mock, lane: primary, work: Publish the mock}]"
        )

        params = %{
          "type" => "publish",
          "ticket" => "801",
          "request_ref" => ref,
          "interpretation" => "Build a mock."
        }

        assert %{
                 "request_ref" => ^ref,
                 "request_at" => ^request_at,
                 "interpretation" => "Build a mock."
               } = instance = workflow_http(:post, "", params)

        assert %{
                 "request_ref" => ^ref,
                 "request_at" => ^request_at,
                 "interpretation" => "Publish a revised mock."
               } =
                 workflow_http(:patch, "/801/interpretation", %{
                   "interpretation" => "Publish a revised mock.",
                   "request_ref" => %{ref | "pos" => 2}
                 })

        assert %{"entries" => [%{"pos" => 1, "body" => ^original, "occurred_at" => ^request_at}]} =
                 http(:get, "/api/v1/conversations/#{id}/entries?around=1&limit=1", nil)

        assert %{
                 "request_ref" => ^ref,
                 "request_at" => ^request_at,
                 "finished_at" => nil,
                 "observed_at" => observed,
                 "lead_time_ms" => lead
               } =
                 workflow_http(:get, "/801/timing")

        assert lead == milliseconds_between(request_at, observed)
        assert lead >= 3_600_000
        complete(ctx.engine, current(instance, "mock"), %{})
        finished = current(show(ctx.engine), "mock")["exited_at"]

        assert %{"finished_at" => ^finished, "lead_time_ms" => final_lead} =
                 workflow_http(:get, "/801/timing")

        assert final_lead == milliseconds_between(request_at, finished)
      end

      test "a native voice request uses the time of the original user turn", ctx do
        journal = TestSupport.setup(ctx)
        separate_conversation_roots(journal.root)
        assert {:ok, root} = Context.without(&Paths.voice_conversation_state_dir/0)
        assert {:ok, project_root} = Paths.voice_conversation_state_dir()
        refute root == project_root
        id = "vc_abcdefghijklmnopqrstuv"
        request_at = journal.now |> DateTime.add(-1_800, :second) |> DateTime.to_iso8601()

        assert {:ok, transcript} =
                 VoiceConverse.TranscriptStore.open(root, id, %{target: "executor"})

        try do
          assert :ok =
                   VoiceConverse.TranscriptStore.append(transcript, %{
                     type: "user_turn",
                     turn_id: "user",
                     text: "Publish the new mock.",
                     at: request_at
                   })
        after
          VoiceConverse.TranscriptStore.close(transcript)
        end

        ref = %{"conversation_id" => id, "pos" => 2}

        assert {:ok, %{"request_ref" => ^ref, "request_at" => ^request_at}} =
                 WorkflowEngine.start("mock-review", "801", %{"request_ref" => ref}, ctx.engine)

        assert {:ok, %{"lead_time_ms" => elapsed}} = WorkflowEngine.timing("801", ctx.engine)
        assert elapsed >= 1_800_000
      end

      test "deploy and verify stages publish completed milestones and preserve artifact capture time",
           ctx do
        Aiur.TestSupport.start_owned_endpoint!()

        File.write!(Path.join(ctx.definitions, "release.yaml"), """
        version: 1
        id: release
        stages:
          - {id: release, lane: delivery, work: Deploy the result, milestone: deploy}
          - {id: smoke, lane: delivery, needs: [release], work: Check the result, milestone: verify}
        """)

        assert :ok = Exchange.subscribe("ticket.801.workflow.#", ctx.exchange)
        captured_at = DateTime.utc_now() |> DateTime.add(-60, :second) |> DateTime.to_iso8601()
        artifact = %{"ref" => "artifacts/smoke.png", "captured_at" => captured_at}
        assert {:ok, instance} = WorkflowEngine.start("release", "801", ctx.engine)
        release = complete(ctx.engine, current(instance, "release"), %{})

        smoke =
          complete(
            ctx.engine,
            current(show(ctx.engine), "smoke"),
            %{"artifact" => artifact["ref"]},
            %{"artifacts" => [artifact]}
          )

        reconcile(ctx.engine)

        assert_receive {:event, %{"attempt" => ^release, topic: "ticket.801.workflow.deploy"}},
                       1_000

        assert_receive {:event,
                        %{
                          "attempt" => ^smoke,
                          "stage" => "smoke",
                          "artifacts" => [^artifact],
                          topic: "ticket.801.workflow.artifacts.captured"
                        }},
                       1_000

        assert_receive {:event, %{"attempt" => ^smoke, topic: "ticket.801.workflow.verify"}},
                       1_000

        finished = current(show(ctx.engine), "smoke")["exited_at"]
        assert captured_at != finished
        assert %{"finished_at" => ^finished} = timing = workflow_http(:get, "/801/timing")
        assert timing_attempt(timing, smoke)["artifacts"] == [Map.put(artifact, "stage", "smoke")]
      end

      defp separate_conversation_roots(root) do
        Isolation.with_app_env!(:aiur, :conversation_state_dir, nil)
        Isolation.with_app_env!(:aiur, :decision_state_dir, nil)
        Isolation.with_app_env!(:aiur, :project_identity_source, RequestIdentity)
        Isolation.with_system_env!("AIUR_BG_STATE_DIR", root)
        Isolation.with_system_env!("AIUR_INSTANCE_KEY", "workflow-request")
      end

      defp timing_attempt(timing, id), do: Enum.find(timing["attempts"], &(&1["attempt"] == id))

      defp milliseconds_between(from, to) do
        {:ok, start, _} = DateTime.from_iso8601(from)
        {:ok, finish, _} = DateTime.from_iso8601(to)
        DateTime.to_unix(finish, :millisecond) - DateTime.to_unix(start, :millisecond)
      end
    end
  end
end
