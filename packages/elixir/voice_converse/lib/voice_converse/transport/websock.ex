if Code.ensure_loaded?(WebSockAdapter) and Code.ensure_loaded?(Bandit) do
  defmodule VoiceConverse.Transport.WebSock do
    @moduledoc """
    Standalone, loopback-only-by-default WebSocket transport for a VoiceConverse instance.

    The transport is optional: this module is compiled only when the host includes
    `websock_adapter` and `bandit`. Tokens are verified by the host-provided token issuer with
    the `"converse"` scope; the token itself never becomes session state or a log value.
    """

    alias VoiceConverse.{Events, Ports}

    @max_frame_bytes 400_000
    @token_scope "converse"

    @doc "Starts a standalone Bandit listener. The listener binds IPv4 loopback by default."
    @spec start_link(keyword()) :: Supervisor.on_start()
    def start_link(opts) do
      opts = normalize_options(opts)

      Bandit.start_link(
        scheme: :http,
        plug: {VoiceConverse.Transport.WebSock.Plug, opts},
        ip: Keyword.fetch!(opts, :ip),
        port: Keyword.fetch!(opts, :port),
        startup_log: false
      )
    end

    @doc "A child spec for embedding the standalone listener in a host supervision tree."
    @spec child_spec(keyword()) :: Supervisor.child_spec()
    def child_spec(opts) do
      %{
        id: {__MODULE__, Keyword.get(opts, :name, __MODULE__)},
        start: {__MODULE__, :start_link, [opts]},
        type: :worker
      }
    end

    @doc false
    @spec socket_state(keyword(), boolean()) :: map()
    def socket_state(opts, authorized? \\ false) do
      %{
        authorized?: authorized?,
        instance: Keyword.get(opts, :instance, VoiceConverse),
        conversation_id: nil,
        api: Keyword.get(opts, :api, %{})
      }
    end

    @doc false
    @spec authorized?(Elixir.Plug.Conn.t(), keyword()) :: boolean()
    def authorized?(conn, opts) do
      case request_token(conn) do
        nil -> false
        token -> verify_token(token, opts)
      end
    end

    @doc false
    @spec max_frame_bytes() :: pos_integer()
    def max_frame_bytes, do: @max_frame_bytes

    defp normalize_options(opts) do
      opts
      |> Keyword.put_new(:instance, VoiceConverse)
      |> Keyword.put_new(:ip, {127, 0, 0, 1})
      |> Keyword.put_new(:port, 0)
    end

    defp request_token(conn) do
      case Elixir.Plug.Conn.get_req_header(conn, "authorization") do
        ["Bearer " <> token] when byte_size(token) > 0 ->
          token

        [_ | _] ->
          nil

        [] ->
          conn = Elixir.Plug.Conn.fetch_query_params(conn)
          Map.get(conn.query_params, "token")
      end
    end

    defp verify_token(token, opts) do
      with issuer when is_atom(issuer) <- Keyword.get(opts, :token_issuer),
           {:ok, _claims} <-
             Ports.call_port(issuer, :verify, [token, @token_scope, [instance: opts[:instance]]], :token) do
        true
      else
        _ -> false
      end
    end

    defmodule Plug do
      @moduledoc false
      @behaviour Elixir.Plug

      @impl Elixir.Plug
      def init(opts), do: opts

      @impl Elixir.Plug
      def call(%{method: "GET"} = conn, opts) do
        state =
          VoiceConverse.Transport.WebSock.socket_state(opts, VoiceConverse.Transport.WebSock.authorized?(conn, opts))

        WebSockAdapter.upgrade(conn, VoiceConverse.Transport.WebSock.Socket, state,
          max_frame_size: VoiceConverse.Transport.WebSock.max_frame_bytes(),
          max_fragmented_message_size: VoiceConverse.Transport.WebSock.max_frame_bytes()
        )
      end

      def call(conn, _opts), do: Elixir.Plug.Conn.send_resp(conn, 404, "not found")
    end

    defmodule Socket do
      @moduledoc false
      @behaviour WebSock

      require Logger

      alias VoiceConverse.{Events, Wire}

      @max_frame_bytes 400_000

      @impl WebSock
      def init(%{authorized?: false} = state), do: {:stop, :unauthorized, {4401, "unauthorized"}, state}
      def init(state), do: {:ok, state}

      @impl WebSock
      # The adapter rejects this before allocating a complete frame. Keep this guard for direct
      # callback users and alternate adapters that do not honour the upgrade option.
      def handle_in({payload, _opcode}, state) when is_binary(payload) and byte_size(payload) > @max_frame_bytes,
        do: error(state, "frame_too_large", "Frame exceeds 400000 bytes.")

      def handle_in({payload, opcode}, state) when is_binary(payload) do
        case data_opcode(opcode) do
          :text -> handle_text(payload, state)
          :binary -> error(state, "invalid_frame", "Frames must be JSON text.")
          :unknown -> {:ok, state}
        end
      end

      # `WebSock` specifies `{payload, opcode: :text | :binary}` and that is what Bandit and
      # `WebSockAdapter` deliver. The bare atom shape is retained for direct callback callers.
      defp data_opcode(opcode) when opcode in [:text, :binary], do: opcode

      defp data_opcode(opcode) when is_list(opcode) do
        case List.keyfind(opcode, :opcode, 0) do
          {:opcode, value} -> data_opcode(value)
          nil -> :unknown
        end
      end

      defp data_opcode(_opcode), do: :unknown

      defp handle_text(payload, state) do
        with {:ok, frame} <- Wire.decode(payload) do
          dispatch(frame, state)
        else
          {:error, :unsupported_version} -> error(state, "unsupported_version", "Unsupported frame version.")
          {:error, :invalid_frame} -> error(state, "invalid_frame", "Invalid voice frame.")
        end
      end

      @impl WebSock
      def terminate(_reason, %{conversation_id: conversation_id} = state) when is_binary(conversation_id) do
        _ = invoke(state, :unsubscribe, [state.instance, conversation_id, self()])
        :ok
      end

      def terminate(_reason, _state), do: :ok

      @impl WebSock
      def handle_info({:voice_conversation_state, conversation_id, name}, %{conversation_id: conversation_id} = state),
        do: push(%{"v" => 1, "type" => "state", "state" => to_string(name)}, state)

      # An ended session may already be gone when the browser closes its socket.
      def handle_info({:voice_conversation, id, {:ended, _reason} = event}, %{conversation_id: id} = state),
        do: push(event_frame(event), %{state | conversation_id: nil})

      def handle_info({:voice_conversation, conversation_id, event}, %{conversation_id: conversation_id} = state) do
        case event_frame(event) do
          nil -> {:ok, state}
          frame -> push(frame, state)
        end
      end

      def handle_info(_message, state), do: {:ok, state}

      defp dispatch(%{"type" => "start", "target" => target}, %{conversation_id: nil} = state) do
        case invoke(state, :start_session, [state.instance, target]) do
          {:ok, conversation_id} ->
            case invoke(state, :subscribe, [state.instance, conversation_id, self()]) do
              :ok -> {:ok, %{state | conversation_id: conversation_id}}
              {:error, reason} -> operation_error(state, reason)
            end

          {:error, reason} ->
            operation_error(state, reason)
        end
      end

      defp dispatch(%{"type" => "start"}, state), do: error(state, "session_exists", "A session is already open.")

      defp dispatch(%{"type" => "audio", "data_b64" => audio}, %{conversation_id: conversation_id} = state)
           when is_binary(conversation_id) do
        case invoke(state, :push_audio, [state.instance, conversation_id, audio]) do
          :ok -> {:ok, state}
          {:error, reason} -> operation_error(state, reason)
        end
      end

      defp dispatch(%{"type" => "text", "text" => text}, %{conversation_id: conversation_id} = state)
           when is_binary(conversation_id) do
        case invoke(state, :push_text, [state.instance, conversation_id, text]) do
          :ok -> {:ok, state}
          {:error, reason} -> operation_error(state, reason)
        end
      end

      defp dispatch(%{"type" => "end"}, %{conversation_id: conversation_id} = state) when is_binary(conversation_id) do
        case invoke(state, :end_session, [state.instance, conversation_id, :user_end]) do
          :ok -> {:ok, state}
          {:error, reason} -> operation_error(state, reason)
        end
      end

      defp dispatch(
             %{"type" => "confirm_draft", "draft_id" => draft_id} = frame,
             %{conversation_id: conversation_id} = state
           )
           when is_binary(conversation_id) do
        edited_text = Map.get(frame, "edited_text")

        case invoke(state, :confirm_draft, [state.conversation_id, draft_id, edited_text]) do
          :ok -> {:ok, state}
          {:ok, _draft} -> {:ok, state}
          {:error, reason} -> operation_error(state, reason)
        end
      end

      defp dispatch(%{"type" => "discard_draft", "draft_id" => draft_id}, %{conversation_id: conversation_id} = state)
           when is_binary(conversation_id) do
        case invoke(state, :discard_draft, [state.conversation_id, draft_id]) do
          :ok -> {:ok, state}
          {:ok, _draft} -> {:ok, state}
          {:error, reason} -> operation_error(state, reason)
        end
      end

      defp dispatch(%{"type" => "playback_state"} = frame, %{conversation_id: id} = state) when is_binary(id) do
        case invoke(state, :playback_state, [state.instance, id, frame]) do
          :ok -> {:ok, state}
          {:error, reason} -> operation_error(state, reason)
        end
      end

      defp dispatch(_frame, state), do: error(state, "invalid_frame", "Frame is not valid in this direction.")

      defp invoke(%{api: api} = state, operation, args) do
        case Map.fetch(api, operation) do
          {:ok, fun} -> apply(fun, args)
          :error -> default_invoke(state, operation, args)
        end
      end

      defp default_invoke(_state, :start_session, [instance, target]), do: VoiceConverse.start_session(instance, target)

      defp default_invoke(_state, :subscribe, [instance, conversation_id, subscriber]),
        do: VoiceConverse.subscribe(instance, conversation_id, subscriber)

      defp default_invoke(_state, :unsubscribe, [instance, conversation_id, subscriber]),
        do: VoiceConverse.unsubscribe(instance, conversation_id, subscriber)

      defp default_invoke(_state, :push_audio, [instance, conversation_id, audio]),
        do: VoiceConverse.push_audio(instance, conversation_id, audio)

      defp default_invoke(_state, :push_text, [instance, conversation_id, text]),
        do: VoiceConverse.push_text(instance, conversation_id, text)

      defp default_invoke(_state, :playback_state, [instance, id, frame]),
        do: VoiceConverse.playback_state(instance, id, frame)

      defp default_invoke(_state, :end_session, [instance, conversation_id, reason]),
        do: VoiceConverse.end_session(instance, conversation_id, reason)

      defp default_invoke(%{instance: instance}, :confirm_draft, [conversation_id, draft_id, edited_text]) do
        opts = [origin: :client] ++ if(is_nil(edited_text), do: [], else: [edited_text: edited_text])
        VoiceConverse.confirm_draft(instance, conversation_id, draft_id, opts)
      end

      defp default_invoke(%{instance: instance}, :discard_draft, [conversation_id, draft_id]) do
        VoiceConverse.discard_draft(instance, conversation_id, draft_id, origin: :client)
      end

      defp event_frame(%Events.UserTranscript{text: text, final?: final?}),
        do: %{"v" => 1, "type" => "transcript", "kind" => if(final?, do: "final", else: "partial"), "text" => text}

      defp event_frame(%Events.AgentText{turn_id: turn_id, text: text, final?: final?}),
        do: %{"v" => 1, "type" => "agent_text", "turn_id" => to_string(turn_id), "text" => text, "final" => final?}

      defp event_frame(%Events.AgentTextTiming{} = event), do: hd(VoiceConverse.EventFrames.frames(event))
      defp event_frame({:session_info, info}), do: hd(VoiceConverse.EventFrames.frames({:session_info, info}))
      defp event_frame(%Events.Usage{} = event), do: hd(VoiceConverse.EventFrames.frames(event))

      defp event_frame(%Events.AgentAudio{turn_id: turn_id, format: format, data_b64: data_b64}),
        do: %{
          "v" => 1,
          "type" => "agent_audio",
          "turn_id" => to_string(turn_id),
          "format" => to_string(format),
          "data_b64" => data_b64
        }

      defp event_frame(%Events.Interruption{turn_id: turn_id}),
        do: %{"v" => 1, "type" => "interrupted", "turn_id" => to_string(turn_id)}

      defp event_frame({:draft, %{status: status} = record}) when status in ["proposed", "unknown"],
        do: Map.put(record, :v, 1)

      defp event_frame({:draft, %{draft_id: id, status: status}}),
        do: %{v: 1, type: "delivery", draft_id: id, status: status}

      defp event_frame({:error, code, message}),
        do: %{"v" => 1, "type" => "error", "code" => to_string(code), "message" => message}

      defp event_frame({:ended, reason}), do: %{"v" => 1, "type" => "ended", "reason" => to_string(reason)}

      defp event_frame(_event), do: nil

      defp push(frame, state) do
        case Wire.encode(frame) do
          {:ok, json} ->
            {:push, {:text, json}, state}

          {:error, reason} ->
            Logger.warning("voice WebSocket frame encoding failed: #{inspect(reason)}")
            {:push, {:text, ~s({"v":1,"type":"error","code":"internal","message":"Internal transport error."})}, state}
        end
      end

      defp error(state, code, message),
        do: push(%{"v" => 1, "type" => "error", "code" => code, "message" => message}, state)

      defp operation_error(state, :not_client), do: error(state, "not_client", "Client origin is required.")
      defp operation_error(state, :not_found), do: error(state, "not_found", "Requested draft was not found.")

      defp operation_error(state, :invalid_transition),
        do: error(state, "invalid_transition", "Draft cannot transition now.")

      defp operation_error(state, :target_stale), do: error(state, "target_stale", "Draft target is stale.")

      defp operation_error(state, :capability_unavailable),
        do: error(state, "capability_unavailable", "Capability is unavailable.")

      defp operation_error(state, :outcome_unknown),
        do: error(state, "outcome_unknown", "Delivery is uncertain; the agent may still receive the question.")

      defp operation_error(state, _reason), do: error(state, "internal", "Internal transport error.")
    end
  end
end
