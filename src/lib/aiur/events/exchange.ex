defmodule Aiur.Events.Exchange do
  @moduledoc "Routes event topics within the active Aiur project."

  # aiur:event-bus-boundary-member
  alias Aiur.Events.TopicExchange

  @spec child_spec(keyword()) :: Supervisor.child_spec()
  def child_spec(opts), do: %{id: __MODULE__, start: {__MODULE__, :start_link, [opts]}}

  @spec start_link(keyword()) :: GenServer.on_start()
  defdelegate start_link(opts \\ []), to: TopicExchange

  @spec subscribe(String.t(), GenServer.server()) :: :ok
  defdelegate subscribe(pattern, server \\ Aiur.Events.exchange_server()), to: TopicExchange

  @spec unsubscribe(String.t(), GenServer.server()) :: :ok
  defdelegate unsubscribe(pattern, server \\ Aiur.Events.exchange_server()), to: TopicExchange

  @spec publish(String.t(), term(), GenServer.server()) :: non_neg_integer()
  defdelegate publish(topic, event, server \\ Aiur.Events.exchange_server()), to: TopicExchange

  @spec bindings_for(pid(), GenServer.server()) :: [String.t()]
  defdelegate bindings_for(pid, server \\ Aiur.Events.exchange_server()), to: TopicExchange

  @spec matches?(String.t(), String.t()) :: boolean()
  defdelegate matches?(pattern, topic), to: TopicExchange
end
