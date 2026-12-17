defmodule Aiur.OpenAICompat.Transport do
  @moduledoc false

  alias Aiur.OpenAICompat.{Concurrency, CreditLimit, OpenRouterTrace, OutputTokens}
  alias Aiur.UsageEnvelope

  # One request, plus at most one retry — for two reasons only, both of which
  # mean the *cap*, not the model, was wrong:
  #
  #   * the provider refused the output-token reservation for lack of credit
  #     (HTTP 402), answered by a smaller cap at `CreditLimit.retry_cap/2`;
  #   * the completion stopped on the cap (`finish_reason: "length"`), answered
  #     by `OutputTokens.escalate/1`.
  #
  # A second refusal of either kind is returned to the coding agent, which
  # pauses the route rather than failing the turn (#7514).
  @spec complete(map(), [map()], [map()]) :: {:ok, map()} | {:error, term()}
  def complete(config, messages, tools) do
    attempt(config, messages, tools, cap(config), :initial)
  end

  @doc "One request with an exact output cap, no tools and no retry, for a caller that fences spend itself."
  @spec complete_once(map(), [map()], pos_integer()) :: {:ok, map()} | {:error, term()}
  def complete_once(config, messages, cap) when is_integer(cap) and cap > 0 do
    request = config |> build_request(messages, [], cap) |> OpenRouterTrace.attach(config)

    with {{:ok, response}, _in_flight} <- request(config, request),
         :ok <- status(response) do
      decode(config, response)
    else
      {{:error, _reason} = error, _in_flight} -> error
      {:error, _reason} = error -> error
    end
  end

  defp cap(config), do: OutputTokens.resolve(Map.get(config, :max_output_tokens))

  defp attempt(config, messages, tools, cap, stage) do
    request = config |> build_request(messages, tools, cap) |> OpenRouterTrace.attach(config)
    {result, in_flight} = request(config, request)

    case result do
      {:ok, response} -> respond(config, response, in_flight, messages, tools, cap, stage)
      {:error, _reason} = error -> error
    end
  end

  defp respond(config, response, in_flight, messages, tools, cap, stage) do
    case status(response) do
      :ok ->
        with {:ok, completion} <- decode(config, response),
             :ok <- completion_status(config.transport, completion) do
          {:ok,
           completion
           |> Map.put(:headers, Map.get(response, :headers, %{}))
           |> Map.put(:local_in_flight, in_flight)}
        else
          {:error, {:incomplete_provider_response, "length"} = reason} ->
            retry_with(config, messages, tools, stage, {:error, reason}, {:ok, OutputTokens.escalate(cap)})

          {:error, _reason} = error ->
            error
        end

      {:error, {:http_error, 402, detail}} ->
        cond do
          CreditLimit.key_limit?(detail) ->
            {:error, :credit_limited}

          CreditLimit.error?(detail) ->
            retry_with(
              config,
              messages,
              tools,
              stage,
              {:error, :credit_limited},
              CreditLimit.retry_cap(cap, detail)
            )

          true ->
            {:error, {:http_error, 402, detail}}
        end

      {:error, _reason} = error ->
        error
    end
  end

  defp retry_with(config, messages, tools, stage, _fallback, {:ok, next_cap}) when stage == :initial and is_integer(next_cap) do
    attempt(config, messages, tools, next_cap, :retried)
  end

  defp retry_with(_config, _messages, _tools, _stage, fallback, _next_cap), do: fallback

  defp request(%{quirks: %{local_concurrency_limit: true}} = config, request) do
    Concurrency.with_slot(config.backend, fn -> config.request_fun.(request) end)
  end

  defp request(config, request), do: {config.request_fun.(request), nil}

  defp build_request(%{transport: :chat_completions} = config, messages, tools, cap) do
    %{
      method: :post,
      url: endpoint(config.base_url, "/chat/completions"),
      headers: request_headers(config),
      json:
        maybe_put_provider(
          maybe_put_models(
            %{
              "model" => config.model,
              "messages" => messages,
              "max_tokens" => cap
            }
            |> put_tools(tools),
            config
          ),
          config
        )
    }
  end

  defp build_request(%{transport: :responses} = config, messages, tools, cap) do
    %{
      method: :post,
      url: endpoint(config.base_url, "/responses"),
      headers: request_headers(config),
      json: %{"model" => config.model, "input" => messages, "tools" => tools, "max_output_tokens" => cap}
    }
  end

  # Providers reject `tool_choice` without tools, so a toolless request sends neither.
  defp put_tools(json, []), do: json
  defp put_tools(json, tools), do: Map.merge(json, %{"tools" => tools, "tool_choice" => "auto"})

  # `backend_configs.openrouter.provider` is a settings block for the OpenRouter
  # *transport*: which upstreams it may use, which to avoid, how to sort them.
  # It selects nothing — `agent.priority` does all selection — so it is simply
  # forwarded on the request. Absent for every other backend, whose APIs would
  # reject the unknown key.
  defp maybe_put_provider(json, %{provider: %{} = provider}) when map_size(provider) > 0 do
    Map.put(json, "provider", stringify_keys(provider))
  end

  defp maybe_put_provider(json, _config), do: json

  # A model set: OpenRouter picks between these models itself, in the order
  # the `provider` block ranks them (a set with no `order` is sent with
  # `sort: price`, i.e. cheapest first). `model` stays the primary so the
  # response's served model is what billing reads, not this list.
  defp maybe_put_models(json, %{models: models}) when is_list(models) and models != [] do
    Map.put(json, "models", models)
  end

  defp maybe_put_models(json, _config), do: json

  defp stringify_keys(value) when is_map(value), do: Map.new(value, fn {key, val} -> {to_string(key), stringify_keys(val)} end)
  defp stringify_keys(value) when is_list(value), do: Enum.map(value, &stringify_keys/1)
  defp stringify_keys(value), do: value

  defp request_headers(config) do
    %{"authorization" => "Bearer #{config.api_key}", "content-type" => "application/json"}
    |> maybe_put_openrouter_headers(config)
  end

  defp maybe_put_openrouter_headers(headers, %{quirks: %{openrouter_metadata: true}}),
    do: Map.put(headers, "x-openrouter-metadata", "enabled")

  defp maybe_put_openrouter_headers(headers, _config), do: headers

  defp endpoint(base, suffix), do: String.trim_trailing(base, "/") <> suffix

  defp status(%{status: status}) when status in 200..299, do: :ok
  defp status(%{status: 401}), do: {:error, :unauthorized}
  defp status(%{status: 429}), do: {:error, :rate_limited}
  defp status(%{status: status, body: body}), do: {:error, {:http_error, status, safe_error(body)}}
  defp status(_), do: {:error, :invalid_response}

  defp decode(%{transport: :chat_completions} = config, %{body: body}) when is_map(body) do
    with [choice | _] <- body["choices"],
         message when is_map(message) <- choice["message"] do
      selected_endpoint = selected_endpoint(body)

      {:ok,
       %{
         id: body["id"],
         model: billing_model(config, body, selected_endpoint),
         upstream_model: selected_model(selected_endpoint),
         upstream_provider: upstream_provider(config, selected_endpoint),
         provider: selected_provider(selected_endpoint) || body["provider"],
         message: message,
         text: message["content"],
         reasoning: message["reasoning_content"],
         tool_calls: normalize_chat_tool_calls(message["tool_calls"]),
         finish_reason: choice["finish_reason"],
         usage: body["usage"]
       }}
    else
      _ -> {:error, :invalid_chat_completion}
    end
  end

  defp decode(%{transport: :responses} = config, %{body: body}) when is_map(body) do
    output = List.wrap(body["output"])
    selected_endpoint = selected_endpoint(body)

    message = Enum.find(output, &(&1["type"] == "message")) || %{}
    content = List.wrap(message["content"])
    text = content |> Enum.filter(&(&1["type"] in ["output_text", "text"])) |> Enum.map_join("", &(&1["text"] || ""))
    reasoning = output |> Enum.filter(&(&1["type"] == "reasoning")) |> Enum.map_join("\n", &reasoning_text/1)

    tool_calls =
      output
      |> Enum.filter(&(&1["type"] in ["function_call", "tool_call"]))
      |> Enum.map(fn call -> %{id: call["call_id"] || call["id"], name: call["name"], arguments: call["arguments"]} end)

    {:ok,
     %{
       id: body["id"],
       model: billing_model(config, body, selected_endpoint),
       upstream_model: selected_model(selected_endpoint),
       upstream_provider: upstream_provider(config, selected_endpoint),
       provider: selected_provider(selected_endpoint) || body["provider"],
       output: output,
       message: %{"role" => "assistant", "content" => text},
       text: text,
       reasoning: reasoning,
       tool_calls: tool_calls,
       finish_reason: body["status"],
       usage: body["usage"]
     }}
  end

  defp decode(_config, _response), do: {:error, :invalid_response_body}

  defp completion_status(:responses, %{finish_reason: "completed"}), do: :ok

  defp completion_status(:responses, %{finish_reason: status})
       when status in ["cancelled", "failed", "incomplete", "in_progress", "queued"] do
    {:error, {:incomplete_provider_response, status}}
  end

  defp completion_status(:responses, _completion), do: {:error, :invalid_response_status}

  defp completion_status(:chat_completions, %{finish_reason: reason})
       when reason in ["stop", "tool_calls", "function_call"],
       do: :ok

  defp completion_status(:chat_completions, %{finish_reason: reason})
       when reason in ["content_filter", "length"] do
    {:error, {:incomplete_provider_response, reason}}
  end

  defp completion_status(:chat_completions, _completion), do: {:error, :invalid_finish_reason}

  defp normalize_chat_tool_calls(calls) when is_list(calls) do
    Enum.map(calls, fn call ->
      function = call["function"] || %{}
      %{id: call["id"], name: function["name"], arguments: function["arguments"]}
    end)
  end

  defp normalize_chat_tool_calls(_), do: []

  defp reasoning_text(item) do
    item["summary"]
    |> List.wrap()
    |> Enum.map_join("\n", fn part -> part["text"] || "" end)
  end

  # The identity a call is BILLED under, which is what `Aiur.Usage.PriceTable`
  # is keyed on.
  #
  # The selected-endpoint metadata is preferred, because it is the only thing
  # that resolves a delegating request (`router/auto`) to the model actually
  # served and therefore actually charged. But it reports whatever id the
  # *upstream* uses, and an upstream-native id (`deepseek-chat`) is not an
  # aggregator identity and matches no price row — so taking it blindly made
  # the lookup miss and the call report as unpriced, silently. Aggregator
  # identities are `vendor/model`, so require the slash; anything else falls
  # back to the response's own `model` echo and then to the model we asked for,
  # both of which are aggregator identities by construction.
  #
  # The upstream id is never discarded: it rides along as `:upstream_model`.
  defp billing_model(config, body, selected_endpoint) do
    Enum.find_value(
      [aggregator_slug(selected_model(selected_endpoint)), presence(body["model"]), presence(Map.get(config, :model))],
      & &1
    )
  end

  defp aggregator_slug(model) when is_binary(model), do: if(String.contains?(model, "/"), do: model)
  defp aggregator_slug(_model), do: nil

  defp presence(value) when is_binary(value) and value != "", do: value
  defp presence(_value), do: nil

  defp selected_model(endpoint) do
    case endpoint do
      %{"model" => model} when is_binary(model) and model != "" -> model
      _ -> nil
    end
  end

  defp selected_provider(endpoint) do
    case endpoint do
      %{"provider" => provider} when is_binary(provider) and provider != "" -> provider
      _ -> nil
    end
  end

  defp upstream_provider(%{quirks: %{openrouter_metadata: true}}, selected_endpoint) do
    selected_endpoint
    |> selected_provider()
    |> UsageEnvelope.ledger_safe_identifier()
  end

  defp upstream_provider(_config, _selected_endpoint), do: nil

  defp selected_endpoint(body) do
    case body do
      %{"openrouter_metadata" => %{"endpoints" => %{"available" => available}}} when is_list(available) ->
        available
        |> Enum.reduce_while(nil, fn
          %{"selected" => true} = endpoint, nil -> {:cont, endpoint}
          %{"selected" => true}, _endpoint -> {:halt, :ambiguous}
          _other, endpoint -> {:cont, endpoint}
        end)
        |> case do
          %{} = endpoint -> endpoint
          _missing_or_ambiguous -> nil
        end

      _missing_or_malformed ->
        nil
    end
  end

  defp safe_error(%{"error" => %{"message" => message}}) when is_binary(message) do
    message |> String.slice(0, 500) |> Aiur.SecretRedactor.redact()
  end

  defp safe_error(_), do: "provider request failed"
end
