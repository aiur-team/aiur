defmodule RunConsumer do
  alias Aiur.AgentRunner.Session
  alias Aiur.Orchestrator.DispatchPolicy.IssueStates

  def run(ticket, backend, workspace, opts) do
    active = MapSet.new(["todo", "rework", "human-review"])
    terminal = MapSet.new(["done"])

    with :dispatch <- IssueStates.dispatch_decision(ticket.state, active, terminal) do
      Session.run(
        fn -> backend.start_session(workspace, opts) end,
        fn session -> backend.run_turn(session, ticket.prompt, ticket, []) end,
        fn session -> backend.stop_session(session) end
      )
    end
  end
end
