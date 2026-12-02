defmodule Aiur.AccountsSkipUnavailableTest do
  use ExUnit.Case, async: false

  alias Aiur.Accounts
  alias Aiur.Accounts.UsageReadings

  setup do
    UsageReadings.reset()
    on_exit(&UsageReadings.reset/0)
  end

  defp fail(name, reason, times) do
    for _ <- 1..times, do: UsageReadings.record("claude", name, {:error, reason}, DateTime.utc_now())
  end

  test "priority selection skips a signed-out first account" do
    fail("default", :token_expired, 1)
    assert {:ok, "everdred"} = Accounts.select("claude", ["default", "everdred"], "priority", %{"default" => %{"seven_day" => 10}, "everdred" => %{"seven_day" => 28}})
  end

  test "headroom and balance selection skip an account unknown for 3 probes, not 2" do
    fail("a", :request_failed, 2)
    assert ["a", "b"] = Aiur.Accounts.Availability.skip_unavailable("claude", ["a", "b"])
    fail("a", :request_failed, 1)
    assert ["b"] = Aiur.Accounts.Availability.skip_unavailable("claude", ["a", "b"])
  end

  test "an unavailable account is kept when it is the only one" do
    fail("default", :token_expired, 1)
    assert ["default"] = Aiur.Accounts.Availability.skip_unavailable("claude", ["default"])
  end
end

defmodule Aiur.AccountsCLILoginVerifyTest do
  use ExUnit.Case, async: true

  @moduletag :tmp_dir

  test "an unchanged credentials file fails the login", %{tmp_dir: dir} do
    File.write!(Path.join(dir, ".credentials.json"), "same")
    assert {:error, msg} = Aiur.AccountsCLI.verify_credentials_changed("claude", dir, "same")
    assert msg =~ "did not update"
  end

  test "a rewritten credentials file passes", %{tmp_dir: dir} do
    File.write!(Path.join(dir, ".credentials.json"), "new")
    assert :ok = Aiur.AccountsCLI.verify_credentials_changed("claude", dir, "old")
  end
end
