defmodule Aiur.Executor.Thread do
  @moduledoc """
  The operator↔Executor thread as a host app sees it: one conversation with
  operator and Executor messages, and a send that never drops a message.

  Reads come from the Executor conversation journal, so a message appears once
  the Executor session records it. A send goes through the listener delivery
  port. With no live Executor the message still queues for the next attached
  session and records a wake, so `aiur executor-wait` sees it.
  """

  alias Aiur.Conversation.{Ingest, Ref}
  alias Aiur.Executor.{Send, Session}
  alias Aiur.Executor.{Thread.History, ThreadMedia}
  alias Aiur.Listener

  @queueable [:not_attached, :executor_unreachable]

  @type message :: %{
          id: String.t(),
          pos: pos_integer() | nil,
          request_id: integer() | nil,
          role: String.t(),
          text: String.t(),
          attachments: [map()],
          created_at: String.t() | nil,
          delivery: String.t() | nil
        }

  @doc "Whether the thread exists, whether an Executor is attached and live, and whether a send is accepted."
  @spec info(keyword()) :: map()
  def info(opts \\ []) do
    capability = capability(opts)

    %{
      conversation_id: conversation_id(),
      executor: executor(opts),
      can_send: can_send(capability)
    }
  end

  @doc """
  Operator and Executor messages after journal position `after`, oldest first.
  `next_after` is the position to pass next; it stays put when nothing is new.
  `queued` is every operator message still waiting for an Executor session,
  whatever `after` is; it is kept across a daemon restart.
  """
  @spec messages(non_neg_integer(), pos_integer(), term(), keyword()) ::
          {:ok, %{messages: [message()], next_after: non_neg_integer(), queued: [message()]}} | {:error, atom()}
  def messages(after_pos, limit, principal, opts \\ []) do
    History.messages(after_pos, limit, principal, opts)
  end

  @doc """
  Sends operator text to the Executor. A repeat `client_request_id` with the
  same text returns the same message. Without a live Executor the message is
  queued for the next attached session and a wake is recorded.
  """
  @spec send(String.t(), String.t(), keyword()) :: {:ok, message()} | {:error, term()}
  def send(text, client_request_id, opts \\ []) do
    with {:ok, prepared} <- ThreadMedia.prepare(Keyword.get(opts, :attachments, []), Keyword.get(opts, :media_opts, [])) do
      case capability(opts) do
        :available -> enqueue(text, client_request_id, prepared, opts, false)
        {:unavailable, reason} when reason in @queueable -> enqueue(text, client_request_id, prepared, opts, true)
        {:unavailable, reason} -> {:error, {:executor_unavailable, reason}}
      end
    end
  end

  # `Send.capability/1` reports a missing session before it checks delivery
  # support and read-only mode; a queued send must pass those too.
  defp capability(opts) do
    cond do
      not Keyword.get(opts, :delivery_fun, &Listener.executor_delivery_installed?/0).() -> {:unavailable, :executor_delivery_not_installed}
      not Keyword.get_lazy(opts, :writable, &Aiur.Config.dashboard_writable?/0) -> {:unavailable, :read_only}
      true -> Send.capability(opts)
    end
  end

  defp enqueue(text, client_request_id, prepared, opts, wake?) do
    send_fun = Keyword.get(opts, :listener_send_fun, &Listener.send/3)
    delivery_text = text <> prepared.body

    case send_fun.(Ref.executor(), delivery_text, origin: :http, client_request_id: client_request_id) do
      {:ok, request_id} ->
        finalize_enqueue(request_id, text, prepared, opts, wake?)

      {:error, {:outcome_unknown, _detail}} ->
        {:ok, %{sent(nil, text, "outcome_unknown") | attachments: prepared.attachments}}

      {:error, _reason} = error ->
        error
    end
  end

  defp finalize_enqueue(request_id, text, prepared, _opts, false),
    do: {:ok, %{sent(request_id, text, "queued") | attachments: prepared.attachments}}

  defp finalize_enqueue(request_id, text, prepared, opts, true) do
    case record_wake(request_id, opts) do
      :ok -> {:ok, %{sent(request_id, text, "queued") | attachments: prepared.attachments}}
      {:error, _reason} -> {:error, {:wake_unavailable, request_id}}
    end
  end

  defp record_wake(request_id, opts) do
    now = DateTime.utc_now() |> DateTime.to_iso8601()

    record = %{
      "event_id" => nil,
      "topic" => "executor.thread.message",
      "topic_class" => "executor.thread",
      "ticket" => nil,
      "action" => "operator_message",
      "request_id" => request_id,
      "count" => 1,
      "first_seen_at" => now,
      "last_seen_at" => now
    }

    case Keyword.get(opts, :wake_fun, &Aiur.ExecutorWakeInbox.enqueue/1).(record) do
      :ok -> :ok
      _other -> {:error, :wake_unavailable}
    end
  catch
    :exit, _reason -> {:error, :wake_unavailable}
  end

  defp sent(request_id, text, delivery) do
    %{
      id: if(request_id, do: "req_#{request_id}", else: "req_unknown"),
      pos: nil,
      request_id: request_id,
      role: "operator",
      text: text,
      attachments: [],
      created_at: DateTime.utc_now() |> DateTime.to_iso8601(),
      delivery: delivery
    }
  end

  @doc false
  @spec project_entry(map()) :: message() | nil
  def project_entry(entry), do: History.project_entry(entry)

  @doc "Appends an explicit Executor reply, optionally carrying local media files."
  @spec say(String.t(), [Path.t()], keyword()) :: {:ok, map()} | {:error, atom()}
  def say(text, paths, opts \\ [])

  def say(text, paths, opts) when is_binary(text) and is_list(paths) do
    text = String.trim(text)

    with true <- (text != "" and String.valid?(text)) || {:error, :invalid_text},
         {:ok, uploads} <- import_paths(paths, opts),
         {:ok, prepared} <- ThreadMedia.prepare(Enum.map(uploads, &%{"upload_id" => &1.upload_id, "alt_text" => &1.name}), Keyword.get(opts, :media_opts, [])) do
      message_text = text <> prepared.body
      event = %{role: "assistant", kind: :assistant_message, msg_id: "executor-say-" <> random_id(), body: message_text, timestamp: DateTime.utc_now(), payload: %{}}
      Ingest.append(Ref.executor(), source(), [event])
      {:ok, %{role: "executor", text: text, attachments: prepared.attachments}}
    else
      {:error, _reason} = error -> error
      false -> {:error, :invalid_text}
    end
  end

  def say(_text, _paths, _opts), do: {:error, :invalid_text}

  defp import_paths(paths, opts) when length(paths) <= 8 do
    Enum.reduce_while(paths, {:ok, []}, fn path, {:ok, acc} ->
      case ThreadMedia.import_path(path, Keyword.get(opts, :media_opts, [])) do
        {:ok, upload} -> {:cont, {:ok, [upload | acc]}}
        {:error, reason} -> {:halt, {:error, reason}}
      end
    end)
    |> case do
      {:ok, uploads} -> {:ok, Enum.reverse(uploads)}
      error -> error
    end
  end

  defp import_paths(_paths, _opts), do: {:error, :too_many_attachments}

  defp source do
    %{harness: "executor", role: :executor, provider_session_id: "executor-cli", aiur_attempt_id: nil, transcript_source: %{kind: :executor_cli, locator_hash: nil}, start_reason: :start}
  end

  defp random_id, do: :crypto.strong_rand_bytes(18) |> Base.url_encode64(padding: false)

  defp conversation_id, do: Ref.conversation_id(Ref.executor())

  defp executor(opts) do
    case Keyword.get(opts, :binding_fun, &Session.current/0).() do
      {:ok, %{state: "attached"} = binding} -> %{attached: true, live: Map.get(binding, :live?) == true}
      _ -> %{attached: false, live: false}
    end
  catch
    :exit, _reason -> %{attached: false, live: false}
  end

  defp can_send(:available), do: true
  defp can_send({:unavailable, reason}) when reason in @queueable, do: true
  defp can_send({:unavailable, reason}), do: %{reason: Atom.to_string(reason)}
end
