defmodule Aiur.OpenAICompat.Config do
  @moduledoc false

  alias Aiur.CodingAgent
  alias Aiur.Config, as: AiurConfig
  alias Aiur.Config.Schema.OpenRouterBackend
  alias Aiur.Env.Dotenv
  alias Aiur.OpenAICompat.OutputTokens

  @required ~w(base_url api_key_env transport)a

  @spec resolve(keyword()) :: {:ok, map()} | {:error, term()}
  def resolve(opts) when is_list(opts) do
    backend = Keyword.get(opts, :backend)

    with true <- is_binary(backend) or {:error, :missing_backend},
         {:ok, instance} <- instance_config(backend, opts),
         {:ok, runtime_config} <- backend_config(backend, opts),
         config <- merge_runtime_config(instance, runtime_config),
         {:ok, config} <- validate(config),
         account_name = Keyword.get(opts, :account_name),
         {:ok, api_key} <- fetch_api_key(config.api_key_env, account_name, opts),
         {:ok, model} <- resolve_model(config, opts) do
      {:ok,
       config
       |> Map.put(:backend, backend)
       |> Map.put(:account_name, account_name)
       |> Map.put(:api_key, api_key)
       |> Map.put(:model, model)
       |> Map.put(:max_output_tokens, OutputTokens.resolve(Map.get(config, :max_output_tokens)))
       |> put_route_preferences(model)
       |> Map.put(:request_fun, Keyword.get(opts, :request_fun, &request/1))}
    end
  end

  # OpenRouter's provider preferences and model sets are shaped from the route
  # that actually won dispatch: the model segment names either one model, an
  # inline set, or a named set in `backend_configs.openrouter.routes`.
  defp put_route_preferences(config, model) do
    if Map.get(config, :provider_preferences) == true,
      do: OpenRouterBackend.apply_route(config, model),
      else: config
  end

  defp instance_config(_backend, opts) do
    case Keyword.get(opts, :instance) do
      %{} = instance -> {:ok, atomize(instance)}
      nil -> registry_instance(Keyword.fetch!(opts, :backend))
      _ -> {:error, :invalid_instance_config}
    end
  end

  defp registry_instance(backend) do
    case get_in(CodingAgent.backends(), [backend, :openai_compat]) do
      %{} = instance -> {:ok, atomize(instance)}
      _ -> {:error, {:missing_openai_compat_registry_config, backend}}
    end
  end

  defp backend_config(backend, opts) do
    case Keyword.get(opts, :backend_config) do
      %{} = config ->
        {:ok, atomize(config)}

      nil ->
        fetch_backend_config(backend, opts)

      _ ->
        {:error, :invalid_backend_config}
    end
  end

  defp fetch_backend_config(backend, opts) do
    fetcher = Keyword.get(opts, :backend_config_fetcher, &AiurConfig.backend_config/1)

    case fetcher.(backend) do
      %{} = config -> {:ok, atomize(config)}
      _ -> {:error, :invalid_backend_config}
    end
  rescue
    error -> {:error, {:backend_config_unavailable, Exception.message(error)}}
  catch
    kind, reason -> {:error, {:backend_config_unavailable, {kind, reason}}}
  end

  defp merge_runtime_config(instance, runtime) do
    quirks = Map.merge(Map.get(instance, :quirks, %{}), Map.get(runtime, :quirks, %{}))
    instance |> Map.merge(Map.delete(runtime, :quirks)) |> Map.put(:quirks, quirks)
  end

  defp validate(config) do
    missing = Enum.reject(@required, &valid_required?(config, &1))

    cond do
      missing != [] -> {:error, {:missing_openai_compat_config, missing}}
      config.transport not in [:chat_completions, :responses] -> {:error, {:unsupported_transport, config.transport}}
      true -> {:ok, config}
    end
  end

  defp valid_required?(config, :transport), do: Map.get(config, :transport) in [:chat_completions, :responses]
  defp valid_required?(config, key), do: is_binary(Map.get(config, key)) and String.trim(Map.fetch!(config, key)) != ""

  defp fetch_api_key(env_name, account_name, opts) do
    fetcher =
      Keyword.get(opts, :api_key_fetcher, fn key ->
        account_api_key(env_name, opts) ||
          unless(Aiur.Secrets.secrets_from_env?(), do: account_api_key_from_file(env_name, account_name)) || System.get_env(key)
      end)

    case fetcher.(env_name) do
      value when is_binary(value) and value != "" -> {:ok, value}
      _ -> {:error, {:missing_api_key, env_name}}
    end
  end

  defp account_api_key(env_name, opts) do
    case Keyword.get(opts, :env, []) |> Enum.find(fn {name, _} -> name == env_name end) do
      {_name, value} when is_binary(value) and value != "" -> value
      _ -> nil
    end
  end

  defp account_api_key_from_file(env_name, selected_name) do
    selected_key = if is_binary(selected_name), do: env_name <> "__" <> String.upcase(selected_name), else: env_name
    path = Path.join(System.get_env("HOME") || Path.expand("~"), ".aiur/.env")

    case File.read(path) do
      {:ok, contents} ->
        env = Map.new(Dotenv.parse(contents))
        if selected_key == env_name, do: Map.get(env, env_name), else: Map.get(env, selected_key)

      _ ->
        nil
    end
  end

  defp resolve_model(config, opts) do
    model = Keyword.get(opts, :model) || Map.get(config, :model) || Map.get(config, :default_model)
    if is_binary(model) and String.trim(model) != "", do: {:ok, model}, else: {:error, :missing_model}
  end

  defp atomize(map) when is_map(map) do
    Map.new(map, fn
      {key, value} when is_binary(key) -> {safe_key(key), atomize_value(value)}
      {key, value} -> {key, atomize_value(value)}
    end)
  end

  defp atomize_value(value) when is_map(value), do: atomize(value)
  defp atomize_value("chat_completions"), do: :chat_completions
  defp atomize_value("responses"), do: :responses
  defp atomize_value(value), do: value

  # Only these string keys become atoms. Anything else stays a binary, so an
  # attacker-supplied config key cannot exhaust the atom table.
  @known_keys Map.new(
                ~w(base_url api_key_env model default_model transport quirks management_api_key_env
                   model_discovery reasoning_content_replay text_tool_fallback image_input openrouter_metadata openrouter_trace
                   local_concurrency_limit provider provider_preferences routes models order only ignore
                   allow_fallbacks sort max_price quantizations data_collection require_parameters
                   prompt completion max_output_tokens),
                &{&1, String.to_atom(&1)}
              )

  defp safe_key(key), do: Map.get(@known_keys, key, key)

  defp request(%{url: url, headers: headers, json: json}) do
    case Req.post(url, headers: Map.to_list(headers), json: json, receive_timeout: 300_000, retry: false) do
      {:ok, response} -> {:ok, %{status: response.status, body: response.body, headers: normalize_headers(response.headers)}}
      {:error, reason} -> {:error, reason}
    end
  end

  # Req hands back a map, but a list of pairs normalizes identically.
  defp normalize_headers(headers) do
    Map.new(headers, fn {key, value} -> {String.downcase(to_string(key)), value |> List.wrap() |> List.first()} end)
  end
end
