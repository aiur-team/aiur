defmodule Aiur.Events.PublisherIdentityModeTest do
  @moduledoc """
  The single-account/separate-account split at the self-loop gate (#2501).

  Every case here publishes a comment authored by the configured bot login and
  asserts only on whether the gate let it through, so the assertions cannot pass
  by accident on a build without the marker check: in single-account mode the
  pre-#2501 gate filters on the login alone and returns `:filtered` for the
  human comment these tests require to be delivered.
  """
  use Aiur.TestSupport

  alias Aiur.Events.{Exchange, GithubWebhook, Publisher, Sanitizer, TrustClassifier}
  alias Aiur.GitHub.{AgentCache, AgentMarker, ResourceStore}
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.TestSupport.Isolation
  alias Aiur.Workflow

  @bot "aiur-bot"

  defmodule SharedLoginTrust do
    @behaviour Aiur.Events.TrustClassifier
    @impl true
    def trusted?(author), do: author == "aiur-bot"
  end

  defp configure!(mode) do
    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_label_prefix: "aiur",
      tracker_bot_account: @bot,
      tracker_identity_mode: mode
    )
  end

  defp comment(ticket, body), do: %{issue_number: ticket, comment: %{"body" => body}}

  setup do
    prev_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    on_exit(fn ->
      # `identity_mode` lives in the shared workflow file, so leaving it at
      # `single_account` would silently reconfigure every later test in this
      # partition that does not write the file itself. Restore the default.
      write_workflow_file!(Workflow.workflow_file_path(),
        tracker_kind: "github",
        tracker_repo: "owner/repo",
        tracker_label_prefix: "aiur",
        tracker_bot_account: @bot
      )

      restore_env("GITHUB_TOKEN", prev_token)

      for pattern <- Exchange.bindings_for(self()) do
        Exchange.unsubscribe(pattern)
      end

      Publisher.set_tracked_fn(fn _ -> true end)
    end)

    :ok
  end

  describe "single-account mode" do
    setup do
      configure!("single_account")
      :ok
    end

    test "an agent's own comment, carrying the marker, does not wake the agent" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"
      :ok = Exchange.subscribe(ticket_topic)

      body = "Rework applied, pushed as 1a2b3c4.\n\n" <> AgentMarker.marker()

      assert :filtered =
               Publisher.publish(ticket_topic, comment(ticket, body),
                 issue_number: ticket,
                 actor: @bot
               )

      refute_receive {:event, _}, 100
    end

    @tag :tmp_dir
    test "suppresses the recorded issue edit and relays a later shared-login edit preserving the old marker", %{tmp_dir: root} do
      Isolation.with_app_env!(:aiur, TrustClassifier, SharedLoginTrust)
      ticket = System.unique_integer([:positive])
      topic = "ticket.#{ticket}.issue.body_edited"
      :ok = Exchange.subscribe(topic)
      now = DateTime.utc_now() |> DateTime.truncate(:second)
      opts = [repo: "owner/repo", state_dir: root]
      desc = "Agent scope.\n\n" <> AgentMarker.marker()
      updated = "Human changed scope.\n\n" <> AgentMarker.marker()
      digest = :sha256 |> :crypto.hash(desc) |> Base.encode16(case: :lower)
      key = ResourceStore.key_for_repo(:issue, "owner/repo", ticket)
      dir = AgentCache.resource_dir(key, opts)
      File.mkdir_p!(dir)
      second = DateTime.to_unix(now)
      File.write!(Path.join(dir, digest <> ".edit-receipt"), "#{second} #{second} 123\n")

      delivery = %{
        "action" => "edited",
        "repository" => %{"full_name" => "owner/repo"},
        "sender" => %{"login" => @bot},
        "changes" => %{"body" => %{"from" => "Previous scope."}},
        "issue" => %{"number" => ticket, "body" => desc, "updated_at" => DateTime.to_iso8601(now)}
      }

      assert %{results: [{^topic, :filtered}], published: []} = GithubWebhook.handle_delivery("issues", delivery, opts)
      refute_received {:event, %{topic: ^topic}}

      next_edit = put_in(delivery, ["issue", "body"], updated)
      assert %{published: [^topic]} = GithubWebhook.handle_delivery("issues", next_edit, opts)
      assert_receive {:event, %{topic: ^topic, issue_body: body, author_trusted?: true}}, 500
      assert String.trim(body) == "Human changed scope."
    end

    test "a human comment from the same login is delivered" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"
      :ok = Exchange.subscribe(ticket_topic)

      assert {:ok, _id, count} =
               Publisher.publish(
                 ticket_topic,
                 comment(ticket, "Please use the batched query instead."),
                 issue_number: ticket,
                 actor: @bot
               )

      assert count >= 1
      assert_receive {:event, %{topic: ^ticket_topic, comment: %{"body" => delivered}}}, 500
      assert delivered == "Please use the batched query instead."
    end

    test "an unmarked comment predating the marker reads as human, not as ours" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"
      # The absence of a marker is never evidence that Aiur wrote a comment
      # (#2478, #2498). An old comment carries no marker and must still reach
      # the agent.
      :ok = Exchange.subscribe(ticket_topic)

      assert {:ok, _id, _count} =
               Publisher.publish(
                 ticket_topic,
                 comment(ticket, "Comment posted before identity_mode existed."),
                 issue_number: ticket,
                 actor: @bot
               )

      assert_receive {:event, %{topic: ^ticket_topic}}, 500
    end

    test "a body that only resembles the marker is still treated as human" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"
      :ok = Exchange.subscribe(ticket_topic)

      assert {:ok, _id, _count} =
               Publisher.publish(
                 ticket_topic,
                 comment(ticket, "I saw an `<!-- aiur:agent` fragment in the diff — is that intended?"),
                 issue_number: ticket,
                 actor: @bot
               )

      assert_receive {:event, %{topic: ^ticket_topic}}, 500
    end

    test "a CHANGES_REQUESTED review with a null body reads as human, not as ours" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.pr.review_comment"
      # Reachable, not hypothetical. `GithubCommentsPoller.publish_pr_review_submission/5`
      # puts the raw REST review object under `:comment`, and `actionable_review?/1`
      # passes CHANGES_REQUESTED without inspecting the body — which GitHub returns
      # as null when the reviewer left only inline comments. Since #2473 this is the
      # load-bearing rework signal when there are no threads, so treating it as ours
      # swallows an operator's request for changes outright.
      :ok = Exchange.subscribe(ticket_topic)

      review = %{"state" => "CHANGES_REQUESTED", "body" => nil, "user" => %{"login" => @bot}}

      assert {:ok, _id, _count} =
               Publisher.publish(
                 ticket_topic,
                 %{issue_number: ticket, comment: review},
                 issue_number: ticket,
                 actor: @bot
               )

      assert_receive {:event, %{topic: ^ticket_topic}}, 500
    end

    test "a comment key whose body is missing entirely reads as human" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"
      :ok = Exchange.subscribe(ticket_topic)

      assert {:ok, _id, _count} =
               Publisher.publish(
                 ticket_topic,
                 %{issue_number: ticket, comment: %{"user" => %{"login" => @bot}}},
                 issue_number: ticket,
                 actor: @bot
               )

      assert_receive {:event, %{topic: ^ticket_topic}}, 500
    end

    test "a quote-reply that inherits the agent's marker reads as human" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"
      # GitHub's "Quote reply" copies the body verbatim, HTML comments included.
      # Quoting an agent to disagree with it is the ordinary review gesture, and
      # must not be read as the agent talking to itself.
      :ok = Exchange.subscribe(ticket_topic)

      quoted = """
      > Rework applied, pushed as 1a2b3c4.
      >
      > #{AgentMarker.marker()}

      That is not what I asked for — revert it.
      """

      assert {:ok, _id, _count} =
               Publisher.publish(ticket_topic, comment(ticket, quoted),
                 issue_number: ticket,
                 actor: @bot
               )

      assert_receive {:event, %{topic: ^ticket_topic}}, 500
    end

    test "the sanitizer's authorship record survives its own HTML-comment stripping" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.pr.review_comment"
      # `Sanitizer.github_payload/2` deletes HTML comments as hidden-instruction
      # carriers, so on the CommandScan path the marker is gone from the body by
      # the time the gate runs. The pre-strip record is what keeps the self-loop
      # closed there.
      body = "/aiur rerun the failing job\n\n" <> AgentMarker.marker()
      payload = Sanitizer.github_payload(%{issue_number: ticket, comment: %{"body" => body}}, @bot)

      refute payload.comment["body"] =~ "aiur:agent-authored"
      assert payload.aiur_authored? == true

      assert :filtered =
               Publisher.publish(ticket_topic, payload,
                 issue_number: ticket,
                 actor: @bot,
                 bypass_contamination: true
               )
    end

    test "a sanitized human comment still reaches the agent" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.pr.review_comment"
      :ok = Exchange.subscribe(ticket_topic)

      payload =
        Sanitizer.github_payload(
          %{issue_number: ticket, comment: %{"body" => "/aiur rerun the failing job"}},
          @bot
        )

      assert payload.aiur_authored? == false

      assert {:ok, _id, _count} =
               Publisher.publish(ticket_topic, payload,
                 issue_number: ticket,
                 actor: @bot,
                 bypass_contamination: true
               )

      assert_receive {:event, %{topic: ^ticket_topic}}, 500
    end

    test "a bodyless event from the daemon login is still suppressed on login alone" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.branch.push"
      # No human can author a push into the daemon's own event stream, so there
      # is no ambiguity for a marker to resolve and requiring one would
      # republish every self-emitted event.
      assert :filtered = Publisher.publish(ticket_topic, %{}, actor: @bot)
    end
  end

  describe "separate-account mode" do
    setup do
      configure!("separate_account")
      :ok
    end

    test "the agent's comment is suppressed on the login, with no marker present" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"
      :ok = Exchange.subscribe(ticket_topic)

      assert :filtered =
               Publisher.publish(
                 ticket_topic,
                 comment(ticket, "Rework applied, pushed as 1a2b3c4."),
                 issue_number: ticket,
                 actor: @bot
               )

      refute_receive {:event, _}, 100
    end

    test "a comment from any other login is delivered" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"
      :ok = Exchange.subscribe(ticket_topic)

      assert {:ok, _id, _count} =
               Publisher.publish(ticket_topic, comment(ticket, "Please rebase."),
                 issue_number: ticket,
                 actor: "its-everdred"
               )

      assert_receive {:event, %{topic: ^ticket_topic}}, 500
    end
  end

  describe "mode resolution" do
    test "an install with no identity_mode key behaves as separate-account" do
      ticket = Integer.to_string(System.unique_integer([:positive]))
      ticket_topic = "ticket.#{ticket}.issue.commented"

      write_workflow_file!(Workflow.workflow_file_path(),
        tracker_kind: "github",
        tracker_repo: "owner/repo",
        tracker_label_prefix: "aiur",
        tracker_bot_account: @bot
      )

      assert GitHubConfig.identity_mode() == :separate_account
      refute GitHubConfig.single_account?()

      assert :filtered =
               Publisher.publish(ticket_topic, comment(ticket, "anything at all"),
                 issue_number: ticket,
                 actor: @bot
               )
    end

    test "single_account is read from config, not inferred" do
      configure!("single_account")
      assert GitHubConfig.identity_mode() == :single_account
      assert GitHubConfig.single_account?()
    end
  end
end
