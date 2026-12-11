defmodule Aiur.LandingWatch.QuarantineDirTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch.{QuarantineDir, QuarantinePR}

  @api "https://api.github.com/repos/test-org/test-repo"
  @name "stop_session/1 reports cleanup unknown while the process group remains alive"
  @identity "Aiur.Claude.Repl.ReaperTest :: " <> @name

  test "reads every ticket file of a directory listing and skips other files" do
    listing = [
      %{"name" => "800.txt", "path" => "src/test/quarantine.d/800.txt"},
      %{"name" => "README.md", "path" => "src/test/quarantine.d/README.md"},
      %{"name" => "9.txt", "path" => "src/test/quarantine.d/9.txt"}
    ]

    files = %{"src/test/quarantine.d/800.txt" => "a\t#800", "src/test/quarantine.d/9.txt" => "b\t#9\n"}

    assert {:ok, "a\t#800\nb\t#9\n"} = QuarantineDir.read(fn -> {:ok, listing} end, &{:ok, Map.fetch!(files, &1)})
    assert QuarantineDir.tickets(listing) == [800, 9]
    assert {:ok, ""} = QuarantineDir.read(fn -> {:error, {:github, "missing", %{status: 404}}} end, &flunk("read #{&1}"))
    assert {:error, :boom} = QuarantineDir.read(fn -> {:ok, listing} end, fn _ -> {:error, :boom} end)
  end

  test "only numbered ticket files count as quarantine list files" do
    assert QuarantineDir.list_file?("src/test/quarantine.d/8464.txt")
    assert QuarantineDir.list_file?("src/browser/quarantine.d/7395.txt")
    refute QuarantineDir.list_file?("src/test/quarantine.d/README.md")
    refute QuarantineDir.list_file?("src/test/quarantine.txt")
  end

  test "a test listed in another ticket's file of the quarantine directory gets no PR" do
    parent = self()
    row = "Aiur.Claude.Repl.ReaperTest\t#{@name}\t#800\t2026-12-31"

    request = fn %{method: method, url: url} ->
      send(parent, {:request, method, url})

      case {method, url} do
        {:get, @api <> "/contents/src/test/quarantine.d?ref=main"} ->
          {:ok, %{status: 200, body: [%{"name" => "800.txt", "path" => "src/test/quarantine.d/800.txt"}]}}

        {:get, @api <> "/contents/src/test/quarantine.d/800.txt?ref=main"} ->
          {:ok, %{status: 200, body: %{"encoding" => "base64", "content" => Base.encode64(row)}}}
      end
    end

    opts = [request_fun: request, token: "test-gh-token", base_branch: "main"]

    assert {:ok, :already_quarantined} = QuarantinePR.open(%{identity: @identity, observations: []}, 4786, opts)
    assert {:ok, true} = QuarantinePR.already_quarantined?(@identity, opts)
    refute_received {:request, :post, _}
  end
end
