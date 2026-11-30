defmodule Aiur.Opencode.SessionWriterRegistryTest do
  use ExUnit.Case, async: false

  alias Aiur.Opencode.{SessionWriter, SessionWriterRegistry}
  alias Aiur.Project.Context

  @tag :tmp_dir
  test "writers for the same ticket on the same serve are registered separately", %{tmp_dir: root} do
    a = Aiur.TwoProjectsCase.project("O/A", root)
    b = Aiur.TwoProjectsCase.project("O/B", root)
    identifier = "writer-#{System.unique_integer([:positive])}"
    url = "http://127.0.0.1:1"
    previous_db_path = Application.get_env(:aiur, :opencode_db_path_override)
    Application.put_env(:aiur, :opencode_db_path_override, Path.join(root, "opencode.db"))
    on_exit(fn -> Application.put_env(:aiur, :opencode_db_path_override, previous_db_path) end)

    for {project, session_id} <- [{a, "session-a"}, {b, "session-b"}] do
      Context.with_project(project, fn ->
        assert :not_found = SessionWriterRegistry.lookup(identifier, url)
        writer = {SessionWriter, %{identifier: identifier, base_url: url, session_id: session_id, project: project}}
        pid = start_supervised!(Supervisor.child_spec(writer, id: session_id))

        assert :ok = SessionWriter.await_replay(pid)
        assert {:ok, %{writer_pid: ^pid, session_id: ^session_id}} = SessionWriterRegistry.lookup(identifier)
        assert {:ok, %{writer_pid: ^pid, session_id: ^session_id}} = SessionWriterRegistry.lookup(identifier, url)
        assert [%{base_url: ^url, session_id: ^session_id}] = SessionWriterRegistry.attached(identifier)
      end)
    end

    sessions =
      for %{identifier: ^identifier, session_id: session_id} <- SessionWriterRegistry.all(), do: session_id

    assert Enum.sort(sessions) == ["session-a", "session-b"]
    assert [] = SessionWriterRegistry.attached(identifier)
    assert :not_found = SessionWriterRegistry.lookup(identifier, url)
  end

  describe "lookup/1" do
    test "returns :not_found for an unknown identifier" do
      assert SessionWriterRegistry.lookup("unknown-#{System.unique_integer([:positive])}") ==
               :not_found
    end
  end

  describe "all/0" do
    test "returns a list" do
      result = SessionWriterRegistry.all()
      assert is_list(result)
    end

    test "returns [] when the registry isn't started (one-shot/init shutdown path)" do
      # A foreground one-shot like `aiur init` never boots the registry, so the
      # shutdown walk must not raise `unknown registry`.
      assert SessionWriterRegistry.all(:"unstarted_#{System.unique_integer([:positive])}") == []
    end
  end

  describe "delete_all/1" do
    test "is a no-op on an empty registry" do
      assert SessionWriterRegistry.delete_all() == :ok
      assert SessionWriterRegistry.delete_all(100) == :ok
    end
  end
end
