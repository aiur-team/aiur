defmodule Aiur.RepoBase.ProbeProjectTest do
  use ExUnit.Case, async: true

  alias Aiur.Project
  alias Aiur.Project.Context
  alias Aiur.RepoBase.Probe

  test "remote probes inherit the project that owns the base" do
    parent = self()
    project = %Project{id: "owner/repo", repo: "owner/repo", config_path: "/unused", state_root: "/unused"}

    state = %{
      probe: nil,
      remote_head_fun: fn _ ->
        send(parent, {:context, Context.current()})
        {:ok, "head"}
      end
    }

    updated = Context.with_project(project, fn -> Probe.ensure_probe(state, "repo") end)
    assert_receive {:context, ^project}, 1_000
    assert_receive {:remote_head, _, {:ok, "head"}}, 1_000
    Process.cancel_timer(updated.probe.timer)
    Process.demonitor(updated.probe.ref, [:flush])
  end
end
