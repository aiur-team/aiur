defmodule AiurWeb.DocsFixtureSmokeTest do
  # Boots the documentation dashboard fixture the way the screenshot capture
  # does — a separate `mix run --no-start` VM — because it registers global
  # names (`Aiur.PubSub`, `AiurWeb.Endpoint`) that the test VM already owns.
  use ExUnit.Case, async: false

  @moduletag timeout: 180_000
  @fixture "test/manual/executor_control_center_docs_fixture.exs"

  test "the docs fixture serves Build at home and its alias without the retired Units board" do
    tmp = Path.join(System.tmp_dir!(), "aiur-docs-fixture-#{System.unique_integer([:positive])}")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(tmp) end)

    fixture =
      Port.open({:spawn_executable, System.find_executable("mix")}, [
        :binary,
        :exit_status,
        :stderr_to_stdout,
        args: ["run", "--no-start", @fixture],
        cd: File.cwd!(),
        env: [
          {~c"MIX_ENV", ~c"test"},
          {~c"AIUR_DOCS_TMP", String.to_charlist(tmp)},
          # Port 0: the fixture binds an OS-chosen port and prints it, so no other listener can take it first (#5075).
          {~c"AIUR_DOCS_PORT", ~c"0"}
        ]
      ])

    {:os_pid, os_pid} = Port.info(fixture, :os_pid)
    on_exit(fn -> System.cmd("kill", ["-KILL", "#{os_pid}"], stderr_to_stdout: true) end)

    deadline = System.monotonic_time(:millisecond) + 150_000
    {port, output} = await_ready(fixture, deadline, "")

    for path <- ["/", "/build"] do
      body = await_page(fixture, "http://127.0.0.1:#{port}#{path}", deadline, output)
      assert body =~ ~s(id="build-root")
    end
  end

  defp await_ready(fixture, deadline, output) do
    case Regex.run(~r/docs fixture ready at http:\/\/127\.0\.0\.1:(\d+)/, output) do
      [_, port] ->
        {port, output}

      nil ->
        receive do
          {^fixture, {:data, chunk}} -> await_ready(fixture, deadline, output <> chunk)
          {^fixture, {:exit_status, status}} -> flunk("docs fixture exited with #{status} before it was ready:\n#{String.slice(output, -4_000, 4_000)}")
        after
          max(deadline - System.monotonic_time(:millisecond), 0) -> flunk("docs fixture never became ready:\n#{String.slice(output, -4_000, 4_000)}")
        end
    end
  end

  defp await_page(fixture, url, deadline, output) do
    receive do
      {^fixture, {:data, chunk}} ->
        await_page(fixture, url, deadline, output <> chunk)

      {^fixture, {:exit_status, status}} ->
        flunk("docs fixture exited with #{status} before serving #{url}:\n#{String.slice(output, -4_000, 4_000)}")
    after
      500 ->
        case Req.get(url, auth: {:basic, "example:example"}, retry: false, receive_timeout: 10_000) do
          {:ok, %{status: 200, body: body}} ->
            body

          _not_ready ->
            if System.monotonic_time(:millisecond) > deadline,
              do: flunk("docs fixture never served #{url}:\n#{String.slice(output, -4_000, 4_000)}"),
              else: await_page(fixture, url, deadline, output)
        end
    end
  end
end
