defmodule AiurWeb.Build.QueueOrder do
  @moduledoc """
  The build home Priority list: build queue sets in rank order, moved by drag or keyboard.

  Each set is a feature row: its tickets for the click-through and its newest Command images.

  A move is the same `{:order, name, at}` queue mutation `aiur queue order NAME --to POS`
  sends, so the page and the CLI share one ordering store.
  """

  import Phoenix.Component, only: [assign: 3]
  import Phoenix.LiveView, only: [push_event: 3, start_async: 3]
  alias Aiur.BuildOrder.ProgressRenderer
  alias Aiur.BuildQueue
  alias AiurWeb.{Build.FeatureImages, Build.Payload, EndpointConfig}

  @spec init(Phoenix.LiveView.Socket.t()) :: Phoenix.LiveView.Socket.t()
  def init(socket), do: assign(socket, :queue_order_pending, nil)

  @spec sets(Phoenix.LiveView.Socket.t()) :: {:reply, map(), Phoenix.LiveView.Socket.t()}
  def sets(socket), do: {:reply, Payload.scrub(sets_message()), socket}

  @spec move(Phoenix.LiveView.Socket.t(), term()) :: {:reply, map(), Phoenix.LiveView.Socket.t()}
  def move(socket, params) do
    cond do
      socket.assigns.writable != true or EndpointConfig.get(:dashboard_writable) != true ->
        {:reply, Payload.error(:read_only), socket}

      not valid?(params) ->
        {:reply, Payload.error(:invalid_params), socket}

      socket.assigns.queue_order_pending != nil ->
        {:reply, Payload.error(:busy), socket}

      true ->
        %{"name" => name, "to" => to} = params
        order = EndpointConfig.get(:build_queue_order_fun) || (&BuildQueue.order/2)

        socket =
          socket
          |> assign(:queue_order_pending, name)
          |> start_async(:queue_order, fn -> order.(name, to) end)

        {:reply, Payload.scrub(%{v: 1, kind: "queue-order", name: name, to: to, state: "pending"}), socket}
    end
  end

  @spec result(Phoenix.LiveView.Socket.t(), term()) :: Phoenix.LiveView.Socket.t()
  def result(socket, result) do
    message = Map.merge(%{v: 1, kind: "queue-order-result", name: socket.assigns.queue_order_pending, sets: sets_message()}, outcome(result))

    socket
    |> assign(:queue_order_pending, nil)
    |> push_event("build-queue-order", Payload.scrub(message))
  end

  defp valid?(%{"name" => name, "to" => to}) when is_binary(name) and is_integer(to), do: String.trim(name) != "" and byte_size(name) <= 200 and to >= 0
  defp valid?(_params), do: false

  defp outcome({:ok, :ok}), do: %{ok: true}
  defp outcome({:ok, {:error, :outcome_unknown}}), do: %{ok: false, reason: "outcome_unknown"}
  defp outcome({:exit, _reason}), do: %{ok: false, reason: "outcome_unknown"}

  defp outcome({:ok, {:error, reason}}) when reason in [:not_found, :invalid_position, :store_unavailable, :disabled],
    do: %{ok: false, reason: Atom.to_string(reason)}

  defp outcome(_result), do: %{ok: false, reason: "refused"}

  # Sets in the rank order `QueueRanks.order/3` counts positions in, so a row index is a `to` value.
  defp sets_message do
    show = (EndpointConfig.get(:build_queue_show_fun) || (&BuildQueue.show/0)).()

    if show.status in [:running, :writes_paused] do
      queues = Enum.sort_by(show.queues, &{&1.set_rank, &1.queue_id})
      decisions = if queues == [], do: [], else: FeatureImages.decisions()

      sets =
        Enum.map(queues, fn queue ->
          items = Map.get(queue, :items) || []

          %{
            name: queue.name,
            kind: queue.kind,
            held: queue.held,
            completed: completed(queue.progress),
            total: queue.progress[:total],
            tickets: Enum.map(items, &%{number: &1.number, state: &1.state}),
            images: FeatureImages.for_issues(decisions, Enum.map(items, & &1.number))
          }
        end)

      %{state: "ok", sets: sets}
    else
      %{state: "unavailable", reason: show.status, sets: []}
    end
  end

  # The queue reading becomes the RootSummary progress contract; a count the renderer cannot
  # resolve stays nil, so the page shows a dash, never a zero.
  defp completed(progress) do
    completion =
      ProgressRenderer.json(%{
        progress: progress[:percent],
        progress_resolution: progress[:resolution],
        progress_resolved_count: progress[:resolved],
        member_count: progress[:total]
      })

    if completion["progress"], do: progress[:completed]
  end
end
