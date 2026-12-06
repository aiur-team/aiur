defmodule Aiur.Gateway.SnapshotCLI do
  @moduledoc "Operator CLI for the dashboard's cached, reconciled repository view."

  alias Aiur.Gateway.ReconciledView
  import Aiur.ControlCLI.Protocol, only: [control_error: 1, exit_marker: 1, guarded: 2]

  @spec print(:status | :agents | :commands, boolean()) :: :ok
  def print(command, json) do
    guarded(Atom.to_string(command), fn -> print_view(ReconciledView.current(), command, json) end)
  end

  defp print_view(%{gateways: []}, _command, _json) do
    control_error("aiur: reconciled gateway snapshots are unavailable")
    exit_marker(1)
  end

  defp print_view(view, command, json) do
    if json, do: IO.puts(Jason.encode!(view)), else: render(view, command)
    exit_marker(0)
  end

  @doc false
  @spec render(map(), :status | :agents | :commands) :: :ok
  def render(view, command) do
    connectivity = Map.new(view.gateways, &{&1.name, &1.connectivity})

    for gateway <- view.gateways do
      IO.puts("#{text(gateway.label)} #{gateway.connectivity}#{age(gateway.age_ms)}")
      if command == :commands, do: render_commands(gateway.commands)
    end

    for project <- view.projects do
      IO.puts("\n#{text(project.repo)}")
      render_sources(project.sources)
      render_project(project, connectivity, command)
    end

    :ok
  end

  # Every source states how old its data is, so data from an unreachable or stale
  # gateway never reads as current.
  defp render_sources(sources) do
    for source <- sources do
      IO.puts("  Source #{text(source["gateway"])} #{text(source["freshness"] || "unknown")}#{age(source["age_ms"])}")
    end
  end

  defp render_project(project, _connectivity, :commands) do
    for source <- project.sources do
      commands = source["commands"] || %{}
      IO.puts("  #{text(source["gateway"])} Commands #{text(commands["health"] || "unavailable")}")
      render_commands(commands)
    end
  end

  defp render_project(%{tickets: nil}, _connectivity, _command), do: IO.puts("  Tickets unavailable")

  defp render_project(project, connectivity, command) do
    freshness = Map.new(project.sources, &{&1["gateway"], &1["freshness"]})

    for ticket <- project.tickets, command == :status or ticket["activity"] in ["running", "retrying"] do
      owner = text(ticket["owner_gateway"] || "unknown")
      state = text(ticket["work_state"] || ticket["state"])
      activity = if ticket["activity_stage"], do: " · " <> text(ticket["activity_stage"]), else: ""
      seen = ticket["gateway"]

      IO.puts(
        "  ##{text(ticket["identifier"])} #{state}#{activity} · #{text(ticket["title"])} · Owner #{owner} · Seen on #{text(seen)}#{stale(connectivity[seen], freshness[seen])}"
      )
    end
  end

  # A row taken from a gateway that is not online, or whose data is not current,
  # says so on the row itself.
  defp stale("online", "current"), do: ""
  defp stale("online", freshness), do: " · STALE (#{text(freshness || "unknown")})"
  defp stale(connectivity, _freshness), do: " · STALE (#{text(connectivity || "unknown")})"

  defp render_commands(commands) do
    for command <- (commands || %{})["entries"] || [], command["decision_status"] in ["open", "expired"] do
      IO.puts("    #{text(command["decision_id"])} #{text(command["decision_status"])} #{text(command["summary"])}")
    end

    if commands && commands["more"], do: IO.puts("    More Commands available on this gateway")
  end

  defp age(nil), do: " · age unknown"
  defp age(ms) when ms < 60_000, do: " · #{div(ms, 1000)} sec ago"
  defp age(ms) when ms < 3_600_000, do: " · #{div(ms, 60_000)} min ago"
  defp age(ms), do: " · #{div(ms, 3_600_000)} hr ago"

  defp text(value) when is_binary(value), do: String.replace(value, ~r/\p{C}/u, " ")
  defp text(_value), do: ""
end
