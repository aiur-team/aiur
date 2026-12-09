defmodule Aiur.Gateway.ReconciledViewPolicyTest do
  # Sets the application-wide policy override, so it cannot run alongside other view tests.
  use ExUnit.Case, async: false

  alias Aiur.Gateway.ReconciledView

  setup do
    previous = Application.get_env(:aiur, ReconciledView)
    on_exit(fn -> if previous, do: Application.put_env(:aiur, ReconciledView, previous), else: Application.delete_env(:aiur, ReconciledView) end)
  end

  @tag :tmp_dir
  test "a hung policy yields no ticket list within its timeout and leaves no input file", %{tmp_dir: dir} do
    seen = Path.join(dir, "seen")
    policy = stub(dir, "printf '%s' \"$1\" > '#{seen}'\nexec sleep 30\n")
    Application.put_env(:aiur, ReconciledView, policy: policy, policy_timeout: 300)

    {elapsed, view} = :timer.tc(fn -> ReconciledView.build([gateway()], 300) end, :millisecond)

    assert %{projects: [%{repo: "org/repo", tickets: nil}]} = view
    assert elapsed < 2_000
    assert input = File.read!(seen)
    refute File.exists?(input)
  end

  @tag :tmp_dir
  test "a failing or malformed policy yields no ticket list", %{tmp_dir: dir} do
    for {name, body} <- [{"fails", "exit 3\n"}, {"garbled", "printf 'not-a-row'\n"}] do
      Application.put_env(:aiur, ReconciledView, policy: stub(dir, body, name))
      assert %{projects: [%{tickets: nil}]} = ReconciledView.build([gateway()], 300)
    end
  end

  defp stub(dir, body, name \\ "policy") do
    path = Path.join(dir, name)
    File.write!(path, "#!/bin/sh\n" <> body)
    File.chmod!(path, 0o700)
    path
  end

  defp gateway do
    ticket = %{"identifier" => "12", "activity" => "running", "ownership" => %{"gateway_id" => "a", "epoch" => 1}}
    %{name: "local", id: "a", label: "local", connectivity: "online", observed_at: 300, snapshot: %{"projects" => [%{"repo" => "org/repo", "tickets" => [ticket], "freshness" => "current"}]}}
  end
end
