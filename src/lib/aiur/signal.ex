defmodule Aiur.Signal do
  @moduledoc """
  Synchronous alert port and observability refresh notifications.

  The composition root registers the alert sink under `:aiur, :signal`.
  Alerts run in the caller process, preserving the sink's side-effect order.
  Lifecycle telemetry delegates synchronously to the optional `:lifecycle_sink`;
  an unregistered lifecycle sink is a valid run shape. Writes silently return
  `:ok`, enablement returns `false`, and decoders and anchors return `:skip`.
  """

  require Logger

  @pubsub Aiur.PubSub
  @topic "observability:dashboard"

  @spec alert(String.t(), keyword()) :: :ok | {:error, term()}
  def alert(topic, opts \\ []) do
    with {:ok, sink} <- alert_sink(topic), do: sink.emit_system(topic, opts)
  end

  @spec agent_alert(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def agent_alert(topic, message, opts \\ []) do
    with {:ok, sink} <- alert_sink(topic), do: sink.emit_custom(topic, message, opts)
  end

  @doc false
  @spec executor_wake_hint(keyword(), boolean()) :: String.t() | nil
  def executor_wake_hint(opts, show_active?) do
    case Application.get_env(:aiur, :signal, [])[:wake_status] do
      {module, function} ->
        if Code.ensure_loaded?(module) and function_exported?(module, function, 2), do: apply(module, function, [opts, show_active?])

      _ ->
        nil
    end
  end

  @spec active_attention_alerts() :: [map()]
  def active_attention_alerts do
    case Application.get_env(:aiur, :signal, [])[:alert_sink] do
      sink when is_atom(sink) ->
        if Code.ensure_loaded?(sink) and function_exported?(sink, :active_attention_alerts, 0), do: sink.active_attention_alerts(), else: []

      _unavailable ->
        []
    end
  end

  @spec lifecycle(
          String.t(),
          String.t() | nil,
          atom() | String.t(),
          atom() | String.t(),
          map(),
          keyword()
        ) :: :ok
  def lifecycle(ticket, attempt_id, event, boundary, metadata \\ %{}, opts \\ []) do
    case lifecycle_sink() do
      nil -> :ok
      sink -> sink.record(ticket, attempt_id, event, boundary, metadata, opts)
    end
  end

  @spec backend_message(String.t(), String.t() | nil, String.t(), map(), keyword()) :: :ok
  def backend_message(ticket, attempt_id, backend, message, opts \\ []) do
    case lifecycle_sink() do
      nil -> :ok
      sink -> sink.observe_backend_message(ticket, attempt_id, backend, message, opts)
    end
  end

  @doc "Whether the optional lifecycle sink records events for these options."
  @spec lifecycle_enabled?(keyword()) :: boolean()
  def lifecycle_enabled?(opts \\ []), do: lifecycle_call(:enabled?, [opts], false)

  @type operation :: {:start, String.t(), String.t() | nil} | {:complete, String.t(), String.t() | nil, atom()} | :skip

  @spec decode_codex_operation(map()) :: operation()
  def decode_codex_operation(message), do: lifecycle_call(:decode_codex_operation, [message], :skip)

  @spec decode_claude_operation(map()) :: operation()
  def decode_claude_operation(message), do: lifecycle_call(:decode_claude_operation, [message], :skip)

  @spec external_anchor(map()) :: {:ok, map(), term()} | :skip
  def external_anchor(event), do: lifecycle_call(:external_anchor, [event], :skip)

  @spec terminal_capture(map(), atom()) :: :ok
  def terminal_capture(identity, lifecycle), do: lifecycle_call(:terminal_capture, [identity, lifecycle], :ok)

  @doc "Creates an opaque identity for one dispatched worker attempt."
  @spec new_attempt_id(String.t()) :: String.t()
  def new_attempt_id(ticket) when is_binary(ticket) do
    suffix = 10 |> :crypto.strong_rand_bytes() |> Base.url_encode64(padding: false)
    "#{ticket}:#{suffix}"
  end

  @doc "Classifies a failure reason into a bounded, body-free string."
  @spec reason_class(term()) :: String.t()
  def reason_class(reason) when is_atom(reason), do: Atom.to_string(reason)

  def reason_class(%{__struct__: module}) when is_atom(module) do
    module
    |> Module.split()
    |> List.last()
    |> Macro.underscore()
  end

  def reason_class({tag, _detail}) when is_atom(tag), do: Atom.to_string(tag)
  def reason_class({tag, _detail, _more}) when is_atom(tag), do: Atom.to_string(tag)
  def reason_class(status) when is_integer(status), do: "status_#{status}"
  def reason_class(_reason), do: "unknown"

  @spec subscribe_refresh() :: :ok | {:error, term()}
  @spec subscribe_refresh(Phoenix.PubSub.t()) :: :ok | {:error, term()}
  def subscribe_refresh(pubsub \\ @pubsub), do: Phoenix.PubSub.subscribe(pubsub, @topic)

  @spec refresh() :: :ok | {:error, term()}
  @spec refresh(Phoenix.PubSub.t()) :: :ok | {:error, term()}
  def refresh(pubsub \\ @pubsub) do
    case Process.whereis(pubsub) do
      pid when is_pid(pid) ->
        event_id = System.unique_integer([:monotonic, :positive])
        Phoenix.PubSub.broadcast(pubsub, @topic, {:observability_updated, event_id})

      _ ->
        :ok
    end
  end

  defp lifecycle_call(function, args, default) do
    case lifecycle_sink() do
      nil -> default
      sink -> apply(sink, function, args)
    end
  end

  defp lifecycle_sink, do: Application.get_env(:aiur, :signal, [])[:lifecycle_sink]

  defp alert_sink(topic) do
    case Application.get_env(:aiur, :signal, [])[:alert_sink] do
      nil ->
        Logger.error("signal: no alert sink registered; dropped #{topic}")
        {:error, :signal_sink_unregistered}

      sink ->
        {:ok, sink}
    end
  end
end
