defmodule Aiur.OpenAICompat.HistoryFork do
  @moduledoc false

  alias Aiur.CodingAgent.Backend
  alias Aiur.OpenAICompat.{Conversation, Session, Tools, Transport}
  alias Aiur.Usage.Headless.Emitter
  alias VoiceConverse.AgentFork

  @read_tools ~w(read_file list_files)

  @spec run(Backend.session(), Backend.fork_request()) :: Backend.fork_result()
  def run(%{session_pid: pid} = session, %{prompt: prompt, read_only: true, max_turns: limit, timeout_ms: timeout})
      when is_pid(pid) and is_binary(prompt) and is_integer(limit) and limit > 0 and is_integer(timeout) and timeout > 0 do
    task = Task.async(fn -> copy(session, prompt, limit) end)

    case Task.yield(task, timeout) || Task.shutdown(task, :brutal_kill) do
      {:ok, result} -> result
      nil -> {:error, :timeout}
    end
  end

  def run(_session, _request), do: {:error, :invalid_fork_request}

  defp copy(%{session_pid: pid} = session, prompt, limit) do
    state = Session.get(pid)
    fork_id = "history-copy-#{System.unique_integer([:positive, :monotonic])}"
    question = %{"role" => "user", "content" => AgentFork.native_prompt(prompt)}
    state = %{state | messages: state.messages ++ [question]}
    tools = state.config.transport |> Tools.specs(state.config) |> Enum.filter(&(tool_name(&1) in @read_tools))
    record = fn completion -> record_usage(session, state.config, fork_id, completion) end

    case complete(state, tools, limit, %{}, record) do
      {:ok, text, usage} ->
        {:ok, %{fork_id: fork_id, answer: text, usage: usage}}

      {:error, _} = error ->
        error
    end
  catch
    :exit, _ -> {:error, :session_closed}
  end

  defp complete(_state, _tools, 0, _usage, _record), do: {:error, :fork_turn_limit}

  defp complete(state, tools, remaining, usage, record) do
    with {:ok, completion} <- Transport.complete(state.config, state.messages, tools) do
      record.(completion)
      usage = add_usage(usage, completion)

      case completion do
        %{tool_calls: [], text: text} when is_binary(text) and text != "" ->
          {:ok, text, usage}

        %{tool_calls: []} ->
          {:error, :empty_fork_answer}

        %{tool_calls: calls} ->
          state = Conversation.append_assistant(state, completion)
          state = Enum.reduce(calls, state, &tool_result/2)
          complete(state, tools, remaining - 1, usage, record)
      end
    end
  end

  defp tool_result(call, state) do
    output =
      with true <- call.name in @read_tools,
           {:ok, arguments} <- Tools.decode_and_validate(call.name, call.arguments) do
        Tools.execute(call.name, arguments, %{workspace: state.workspace}, [])["output"]
      else
        _ -> "Tool refused by the read-only fork."
      end

    Conversation.append_tool_result(state, call, output)
  end

  defp tool_name(%{"function" => %{"name" => name}}), do: name
  defp tool_name(%{"name" => name}), do: name

  defp record_usage(session, %{backend: backend, model: model}, fork_id, completion) do
    payload = Map.take(completion, [:usage, :model, :upstream_provider]) |> Map.put("completed_at", DateTime.utc_now())

    Emitter.observe(%{tracker_identity: session[:identity]}, backend, %{payload: payload},
      backend: backend,
      session_id: fork_id,
      turn_id: fork_id,
      request_id: completion.id,
      requested_model: model,
      query_source: "fork"
    )
  end

  defp record_usage(_session, _config, _fork_id, _completion), do: :ok

  defp add_usage(usage, completion) do
    usage
    |> Map.put(:tokens, sum_usage(Map.get(usage, :tokens, %{}), completion.usage))
    |> Map.update(:model, completion.model, fn model -> if(model == completion.model, do: model, else: nil) end)
  end

  defp sum_usage(usage, nil), do: usage

  defp sum_usage(usage, next) when is_map(next) do
    Map.merge(usage, next, fn
      _key, left, right when is_number(left) and is_number(right) -> left + right
      _key, left, right when is_map(left) and is_map(right) -> sum_usage(left, right)
      _key, _left, right -> right
    end)
  end
end
