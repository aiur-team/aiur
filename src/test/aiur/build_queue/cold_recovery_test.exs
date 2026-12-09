defmodule Aiur.BuildQueue.ColdRecoveryTest do
  use ExUnit.Case, async: false

  test "cold server loads producer atoms before decoding persisted latches and stale issue-state outcomes" do
    key = {:promoted_unauthorized, "1"} |> :erlang.term_to_binary() |> Base.encode64()

    encoded_reason = {:stale_issue_state, :none, "in-progress"} |> :erlang.term_to_binary() |> Base.encode64()

    script = """
    defmodule Aiur.Alerts do
      def emit_system(_, _), do: :ok
    end
    defmodule ColdBoundary do
      def open_issue_labels(_), do: :none
      def load do
        {:ok, %{intents: [intent]}} = Aiur.BuildQueue.Model.decode(%{
          "version" => 1, "queues" => [], "items" => [], "edges" => [],
          "intents" => [%{"id" => "cold-intent", "issue_id" => "1", "action" => "promote", "target_labels" => [], "recorded_at_ms" => 1, "outcome" => %{"error" => "#{encoded_reason}"}}],
          "latches" => [%{"key" => "#{key}", "opened_at_ms" => 1, "emitted?" => false}]
        })
        {:error, reason} = intent.outcome
        true = Base.encode64(:erlang.term_to_binary(reason)) == "#{encoded_reason}"
        {:error, :cold_probe_complete}
      end
    end
    {:ok, _task_supervisor} = Task.Supervisor.start_link(name: Aiur.TaskSupervisor)
    false = try do
      String.to_existing_atom("stale_issue_state")
      true
    rescue
      ArgumentError -> false
    end
    {:ok, state} = Aiur.BuildQueue.Server.init(settings: {:ok, %{build_queue: %{enabled: true}}}, tracker: ColdBoundary, store: ColdBoundary)
    true = state.status == :store_unavailable
    IO.puts("cold recovery decoded")
    """

    # Coverage runs cover-compile modules in memory, so :code.which/1 has no path; the app ebin always does.
    ebin = Application.app_dir(:aiur, "ebin")
    {output, status} = System.cmd(System.find_executable("elixir"), ["-pa", ebin, "-e", script], stderr_to_stdout: true)
    assert status == 0, output
    assert output =~ "cold recovery decoded"
  end
end
