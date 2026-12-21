# Run as a standalone Elixir script. Use only a trusted Aiur checkout with the pinned V0 commit.
# Isolate counter storage. No application, persistence, project or network.
defmodule Aiur.JsonStore do
  def read("memory"), do: {:ok, %{"last_id" => 30, "reserved_through" => 40}}
  def write!("memory", _record), do: :ok
end

# The two metadata structs derive this protocol. Encoding is outside the probe.
defprotocol Jason.Encoder do
  def encode(value, options)
end

defimpl Jason.Encoder, for: Any do
  def encode(_, _), do: raise("unexpected serialization")
end

[checkout] = System.argv()
base = "0d67c097abd1b1e69b71cda7720bc692c67d22e8"
Code.compiler_options(no_warn_undefined: :all)

for {prefix, modules} <- [
      {"packages/elixir/backends/lib/aiur",
       ~w(tracker_identity events/topic events/topic_exchange events/event_counter)},
      {"src/lib/aiur", ~w(project project/context opaque_identifier ticket_observation
                    events/id_generator events/exchange events events/trace events/history_store
                    events/catalog/entry events/catalog/attention_entries events/catalog/github_system_entries
                    events/catalog/legacy_entries events/catalog/planned_entries events/catalog/system_entries
                    events/catalog/ticket_entries events/catalog/entries events/catalog events/publisher)}
    ],
    name <- modules do
  file = "#{prefix}/#{name}.ex"
  {source, 0} = System.cmd("git", ["-C", checkout, "show", "#{base}:#{file}"])
  Code.compile_string(source, file)
end

alias Aiur.Events.{Exchange, IdGenerator, Publisher}
{:ok, exchange} = Exchange.start_link(name: Exchange)
topic = "ticket.42.agent.decision.requested"
:ok = Exchange.subscribe(topic)

results =
  for writer <- [:none, :other, :caller, :child] do
    {:ok, counter} = IdGenerator.start_link(path: "memory", clock: fn -> 1 end)

    background =
      if writer == :other do
        Task.async(fn ->
          receive do
            :unrelated_work -> IdGenerator.next_id()
          end
        end)
      end

    :ok = :sys.log(counter, {true, 20})
    before = IdGenerator.peek()

    # Inject a wasted allocation on the operation or delegate it to its own child.
    child =
      case writer do
        :caller ->
          41 = IdGenerator.next_id()
          nil

        :child ->
          task = Task.async(fn -> IdGenerator.next_id() end)
          41 = Task.await(task)
          task.pid

        _ ->
          nil
      end

    {:ok, 999_999, 1} = Publisher.publish_persisted(topic, %{question: "Q?"}, 999_999)

    receive do
      {:event, %{id: 999_999, topic: ^topic, question: "Q?"}} -> :ok
    after
      0 -> raise "missing synchronous delivery"
    end

    # An independent consumer finishes between delivery and the final snapshot.
    if background do
      send(background.pid, :unrelated_work)
      41 = Task.await(background)
    end

    last = IdGenerator.peek()
    {:ok, events} = :sys.log(counter, :get)
    calls = for {:in, {:"$gen_call", {pid, _}, op}} <- events, do: {pid, op}
    me = self()
    {^me, :peek} = List.first(calls)
    {^me, :peek} = List.last(calls)
    writes = for {pid, op} <- calls, op in [:next_id, :reserve_durable_id], do: pid
    :ok = GenServer.stop(counter)

    {writer, before, last, length(writes), Enum.count(writes, &(&1 == me)),
     Enum.count(writes, &(&1 in [me, child]))}
  end

:ok = GenServer.stop(exchange)
IO.inspect(results)

[
  {:none, 40, 40, 0, 0, 0},
  {:other, 40, 41, 1, 0, 0},
  {:caller, 40, 41, 1, 1, 1},
  {:child, 40, 41, 1, 0, 1}
] = results
