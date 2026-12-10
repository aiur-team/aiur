defmodule Aiur.AccountsCLIDuplicateTest do
  @moduledoc "Duplicate logins and unconfigured accounts are flagged, not shown as never-polled accounts (#8806)."

  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.{Accounts, AccountsCLI}
  alias Aiur.Accounts.UsageReadings
  alias Aiur.CodingAgent.HeadroomDispatch
  alias Aiur.Usage.CLI, as: UsageCLI

  setup do
    UsageReadings.reset()
    on_exit(&UsageReadings.reset/0)
    home = Aiur.TestSupport.tmp_root!("aiur-accounts-duplicate")
    previous = System.get_env("HOME")
    System.put_env("HOME", home)

    on_exit(fn ->
      if previous, do: System.put_env("HOME", previous), else: System.delete_env("HOME")
      Aiur.TestCleanup.rm_rf!(home)
    end)

    for {name, email} <- [{"second", "same@example.com"}, {"two", "same@example.com"}, {"work", "other@example.com"}] do
      dir = Path.join([home, ".aiur", "accounts", "claude", name])
      File.mkdir_p!(dir)
      File.write!(Path.join(dir, ".claude.json"), Jason.encode!(%{oauthAccount: %{emailAddress: email}}))
      :ok = Accounts.register("claude", name, dir)
    end

    :ok
  end

  defp configure(names) do
    path = Aiur.Workflow.workflow_file_path()
    write_workflow_file!(path)
    File.write!(path, String.replace(File.read!(path), "\nagent:\n", "\nagent:\n  accounts: #{Jason.encode!(%{claude: names})}\n"))
    :ok = Aiur.WorkflowStore.force_reload()
  end

  defp rows, do: Map.new(AccountsCLI.rows("claude", fn _names -> %{} end), &{&1.name, &1})

  test "the later entry of one login is marked duplicate_of with a fix line" do
    configure(["second", "two"])

    assert %{duplicate_of: "second", freshness: "duplicate", fix: fix} = rows()["two"]
    assert fix =~ "aiur logout claude two"
    refute Map.has_key?(rows()["second"], :duplicate_of)
    refute Map.has_key?(rows()["work"], :duplicate_of)
  end

  test "the configured entry is the one kept" do
    configure(["two"])

    assert rows()["second"].duplicate_of == "two"
    refute Map.has_key?(rows()["two"], :duplicate_of)
  end

  test "polling and selection use one entry per login" do
    configure(["second", "two", "work"])

    assert Accounts.configured_names() == ["second", "work"]
    assert Enum.map(HeadroomDispatch.expand("claude", "claude"), & &1.account) == ["second", "work"]
  end

  test "a signed-out profile does not hide the working one, and stays polled" do
    configure(["second", "two"])
    UsageReadings.record("claude", "second", {:error, :no_oauth_token}, DateTime.utc_now())

    assert Accounts.configured_names() == ["second", "two"]
    assert Enum.map(HeadroomDispatch.expand("claude", "claude"), & &1.account) == ["two"]
    # Selection never offers the signed-out profile as a second account.
    assert Accounts.usable_names("claude", ["second", "two"]) == ["two"]
    refute Map.has_key?(rows()["two"], :duplicate_of)
  end

  test "codex profiles match on email and account id together" do
    for {name, id} <- [{"a", "acct-1"}, {"b", "acct-1"}, {"c", "acct-2"}] do
      dir = Path.join([System.get_env("HOME"), ".aiur", "accounts", "codex", name])
      File.mkdir_p!(dir)
      claims = Base.url_encode64(Jason.encode!(%{email: "same@example.com"}), padding: false)
      File.write!(Path.join(dir, "auth.json"), Jason.encode!(%{tokens: %{account_id: id, id_token: "x.#{claims}.x"}}))
      :ok = Accounts.register("codex", name, dir)
    end

    assert Accounts.usable_names("codex", ["a", "b", "c"]) == ["a", "c"]
  end

  test "a registered account missing from agent.accounts is not_configured" do
    configure(["second"])

    assert %{freshness: "not_configured", fix: fix} = rows()["work"]
    assert fix =~ "agent.accounts.claude"
    assert fix =~ "aiur logout claude work"
    assert rows()["second"].freshness == "usage_not_observed"
  end

  test "aiur usage lists the duplicate and its fix" do
    configure(["second"])
    opts = [meter_views: %{}, account_rows: fn "claude" -> Map.values(rows()) end]

    json = capture_io(fn -> UsageCLI.run("claude", true, opts) end) |> Jason.decode!()
    assert %{"duplicate_of" => "second", "fix" => _} = Enum.find(json["provider"]["fields"]["accounts"], &(&1["name"] == "two"))
    assert capture_io(fn -> UsageCLI.run("claude", false, opts) end) =~ "ACCOUNT claude/two duplicate"

    # Plain `aiur usage` covers every provider.
    all = Keyword.put(opts, :account_rows, fn harness -> if harness == "claude", do: Map.values(rows()), else: [] end)
    json = capture_io(fn -> UsageCLI.run(nil, true, all) end) |> Jason.decode!()
    assert Enum.any?(json["providers"]["claude"]["fields"]["accounts"], &(&1["duplicate_of"] == "second"))
    assert capture_io(fn -> UsageCLI.run(nil, false, all) end) =~ "ACCOUNT claude/two duplicate"
  end

  test "login warns when the profile signs in as an identity another account uses" do
    assert capture_io(:stderr, fn -> capture_io(fn -> AccountsCLI.login("claude", "two", nil) end) end) =~ "same login as second"
    assert capture_io(:stderr, fn -> AccountsCLI.prepare_login_result("claude", "two", nil) end) =~ "same login as second"
    refute capture_io(:stderr, fn -> AccountsCLI.prepare_login_result("claude", "work", nil) end) =~ "same login"

    # Signing the configured profile in again advises removing the other one.
    configure(["two"])
    assert capture_io(:stderr, fn -> AccountsCLI.prepare_login_result("claude", "two", nil) end) =~ "aiur logout claude second"
  end
end
