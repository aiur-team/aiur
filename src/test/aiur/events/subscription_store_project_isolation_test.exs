defmodule Aiur.Events.SubscriptionStoreProjectIsolationTest do
  use ExUnit.Case, async: false

  alias Aiur.Events
  alias Aiur.Events.SubscriptionStore
  alias Aiur.Project
  alias Aiur.Project.Context

  setup do
    root = Aiur.TestSupport.tmp_root!("subscription-project-isolation")
    previous_runtime = Application.fetch_env!(:aiur, :runtime_state_dir)
    previous_decision = Application.fetch_env!(:aiur, :decision_state_dir)
    Application.put_env(:aiur, :decision_state_dir, Path.join(root, "daemon"))

    on_exit(fn ->
      Application.put_env(:aiur, :runtime_state_dir, previous_runtime)
      Application.put_env(:aiur, :decision_state_dir, previous_decision)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    projects =
      for owner <- ["o", "p"] do
        Project.from_machine_entry(%{repo: "#{owner}/a", config: Path.join([root, owner, "config"])}, Path.join([root, owner, "a"]))
      end

    %{root: root, projects: projects}
  end

  test "same issue ID has separate stores and durable files under each project root", %{projects: [a, b]} do
    Application.delete_env(:aiur, :runtime_state_dir)
    a_path = Path.join([a.state_root, "subscriptions", "a.12.subscriptions.json"])
    b_path = Path.join([b.state_root, "subscriptions", "a.12.subscriptions.json"])

    assert_isolated({a, a_path}, {b, b_path})
  end

  test "same issue ID persists and reloads separately under a shared runtime override", %{root: root, projects: [a, b]} do
    shared = Path.join(root, "shared")
    Application.put_env(:aiur, :runtime_state_dir, shared)
    a_path = Path.join([shared, "subscriptions", "o%2Fa.12.subscriptions.json"])
    b_path = Path.join([shared, "subscriptions", "p%2Fa.12.subscriptions.json"])

    assert_isolated({a, a_path}, {b, b_path})
  end

  defp assert_isolated({a, a_path}, {b, b_path}) do
    for project <- [a, b], do: start_store(project)
    for {project, ticket, attention} <- [{a, "42", "a"}, {b, "43", "b"}], do: write_subscription(project, ticket, attention)

    refute as(a, fn -> Events.any_subscriber_matches?("ticket.43.branch.force-push") end)
    refute as(b, fn -> Events.any_subscriber_matches?("ticket.42.branch.force-push") end)

    check_and_reload(a, a_path, "42", "a")
    check_and_reload(b, b_path, "43", "b")
  end

  defp start_store(project) do
    as(project, fn ->
      for {module, opts} <- Events.project_children() do
        assert {:ok, _pid} = module.start_link(opts)
      end

      assert :ok = SubscriptionStore.attach("12")
      assert %{subscribed_to: []} = SubscriptionStore.snapshot("12")
    end)
  end

  defp write_subscription(project, ticket, attention) do
    as(project, fn ->
      assert :ok = SubscriptionStore.add_subscription("12", "ticket.#{ticket}.#", "blocker:auto")
      assert :ok = SubscriptionStore.add_attention("12", attention)
    end)
  end

  defp check_and_reload(project, path, ticket, attention) do
    topic = "ticket.#{ticket}.#"

    as(project, fn ->
      assert [%{"topic" => ^topic}] = SubscriptionStore.subscriptions("12")
      assert {:ok, 1} = SubscriptionStore.open_attention_count_result("12")
      assert Events.any_subscriber_matches?("ticket.#{ticket}.branch.force-push")
      assert {:ok, %{"subscribed_to" => [%{"topic" => ^topic}], "open_attentions" => [^attention]}} = Aiur.JsonStore.read(path)

      assert :ok = SubscriptionStore.stop("12")
      assert :not_found = SubscriptionStore.snapshot("12")
      assert :ok = SubscriptionStore.attach("12")
      assert %{subscribed_to: [%{"topic" => ^topic}], open_attentions: [^attention]} = SubscriptionStore.snapshot("12")
      assert :ok = SubscriptionStore.stop("12")
    end)
  end

  defp as(project, fun) do
    Context.put(project)
    fun.()
  after
    Context.delete()
  end
end
