defmodule Aiur.ModelCatalog do
  @moduledoc """
  Asks a backend's own app-server which models it currently accepts.

  aiur's registry list (`Aiur.CodingAgent.backends/0`) is a baseline, not a
  source of truth — providers ship models faster than this repo is edited.
  Each provider owns its discovery protocol through a registry callback,
  with the shared app-server probe as a default. The CLI must accept the
  model string, so it is the authority worth asking.

  Every failure — CLI not installed, offline, unreadable answer, slow
  start — comes back as `{:error, reason}`. Callers are expected to carry
  on with the registry baseline: discovery makes `aiur init` smarter, it
  must never be what stops it from finishing.
  """

  alias Aiur.AppServer.{Adapter, Transport}
  alias Aiur.{AppServer.Messages, AppServer.Rpc, CodingAgent, Config}
  alias Aiur.Codex.AppServerPort
  alias Aiur.Codex.Config, as: CodexConfig
  alias Aiur.Muse.ModelCatalog, as: MuseModelCatalog
  alias Aiur.Protocol.NodeJSON

  # Distinct from `Messages.initialize_id/0` so the initialize reply is never
  # mistaken for the model list.
  @model_list_id 9_307
  @config_read_id 9_308
  @probe_timeout_ms 20_000
  @probe_frame_bytes 4_194_304
  @effort_cache_ms 60_000
  @effort_cache_key {__MODULE__, :effort_cache}
  # Generous enough that a whole model catalogue arrives as one `:eol` line;
  # `:noeol` fragments are reassembled anyway.
  @port_line_bytes 1_000_000

  @type result :: {:ok, [String.t()]} | {:error, term()}
  @type probe :: (String.t(), keyword() -> {:ok, map()} | {:error, term()})

  @doc """
  Models the backend's installed CLI currently advertises, in the order it
  lists them (providers lead with their newest).

  Pass `probe: fun` to supply the raw `model/list` payload instead of
  spawning the real app-server.
  """
  @spec discover(CodingAgent.backend()) :: result()
  @spec discover(CodingAgent.backend(), keyword()) :: result()
  def discover(backend, opts \\ []) do
    case CodingAgent.backends()[backend] do
      nil ->
        {:error, {:unknown_backend, backend}}

      %{model_catalog: extract} = entry when is_function(extract, 1) ->
        source_backend = Map.get(entry, :model_catalog_backend, backend)
        probe = Keyword.get(opts, :probe, Map.get(entry, :model_probe, &probe_app_server/2))

        with {:ok, payload} <- probe.(source_backend, opts) do
          extract.(payload)
        end

      _ ->
        {:error, {:model_catalog_unsupported, backend}}
    end
  end

  @doc "The selected model's advertised efforts and default, or an error if the catalogue cannot verify them."
  @spec effort_info(String.t(), String.t() | nil, keyword()) :: {:ok, map()} | {:error, term()}
  def effort_info(backend, model, opts \\ [])

  def effort_info(backend, model, opts) when backend in ["codex", "muse"] do
    case cached_effort_result(backend, model, opts) do
      {:hit, result} -> result
      :miss -> with_effort_limit(fn -> cached_effort_info(backend, model, opts) end, opts)
    end
  end

  def effort_info(_backend, _model, _opts), do: {:error, :effort_metadata_unavailable}

  @doc "Bound settings and worker subprocesses separately; excess callers fail without spawning."
  @spec with_effort_limit((-> result)) :: result | {:error, :busy} when result: var
  @spec with_effort_limit((-> result), keyword()) :: result | {:error, :busy} when result: var
  def with_effort_limit(fun, opts \\ []) do
    lane =
      cond do
        opts[:worker] -> :worker
        opts[:request] -> :request
        true -> :settings
      end

    lock = {{__MODULE__, :effort_subprocess, lane}, self()}

    if :global.set_lock(lock, [node()], 0) do
      try do
        fun.()
      after
        :global.del_lock(lock, [node()])
      end
    else
      {:error, :busy}
    end
  end

  defp cached_effort_result(backend, model, opts) do
    if Keyword.has_key?(opts, :probe) or opts[:fresh] do
      :miss
    else
      now = System.monotonic_time(:millisecond)

      case :persistent_term.get(@effort_cache_key, %{})[effort_cache_key(backend, model, opts)] do
        {at, result} when now - at < @effort_cache_ms -> {:hit, result}
        _ -> :miss
      end
    end
  end

  defp effort_cache_key(backend, model, opts), do: {backend, model, opts[:account], opts[:worker_host], opts[:workspace], probe_command(backend)}

  defp cached_effort_info(backend, model, opts) do
    if Keyword.has_key?(opts, :probe) or opts[:fresh] do
      discover_effort_info(backend, model, opts)
    else
      now = System.monotonic_time(:millisecond)
      cache = :persistent_term.get(@effort_cache_key, %{}) |> Map.filter(fn {_key, {at, _}} -> now - at < @effort_cache_ms end)

      key = effort_cache_key(backend, model, opts)

      case cache[key] do
        {_at, result} ->
          result

        nil ->
          cache_effort_info(backend, model, opts, cache, key, now)
      end
    end
  end

  defp cache_effort_info(backend, model, opts, cache, key, now) do
    result = discover_effort_info(backend, model, opts)
    cache = if map_size(cache) >= 128, do: %{}, else: cache
    :persistent_term.put(@effort_cache_key, Map.put(cache, key, {now, result}))
    result
  end

  defp probe_command("codex"), do: CodexConfig.command()
  defp probe_command("muse"), do: Config.backend_config("muse")["command"]

  defp discover_effort_info(backend, model, opts) do
    default_probe = if backend == "muse", do: &MuseModelCatalog.probe/2, else: &probe_effort_app_server/2
    probe = Keyword.get(opts, :probe, default_probe)
    opts = Enum.reject(opts, fn {_key, value} -> is_nil(value) end)

    with {:ok, payload} when is_map(payload) <- probe.(backend, opts),
         models when is_list(models) <- payload[if(backend == "muse", do: "models", else: "data")],
         {:ok, %{"model" => selected, "efforts" => efforts, "default_effort" => default}} when is_binary(selected) and is_list(efforts) <-
           NodeJSON.call("conversation_settings/efforts.mts", %{
             backend: backend,
             model: model || get_in(payload, ["_settings", "model"]),
             models: models,
             backendEfforts: CodingAgent.efforts(backend)
           }) do
      configured = get_in(payload, ["_settings", "model_reasoning_effort"])
      {:ok, %{model: selected, efforts: efforts, default_effort: provider_default(backend, configured, default)}}
    else
      {:error, reason} -> {:error, reason}
      _unavailable -> {:error, :effort_metadata_unavailable}
    end
  end

  defp provider_default("muse", _configured, _default), do: nil
  defp provider_default(_backend, configured, _default) when is_binary(configured), do: configured
  defp provider_default(_backend, _configured, default), do: default

  # Unlike init's model-list probe, settings also need the selected profile's
  # effective config. Read only the two relevant keys and never log the reply.
  defp probe_effort_app_server(family, opts) do
    with {:ok, port} <- open_effort_port(family, opts) do
      pid = probe_pid(port, opts[:worker_host])

      try do
        deadline = deadline(opts)
        Rpc.send_line(port, Messages.initialize_frame())

        with {:ok, _} <- await_probe_response(port, Messages.initialize_id(), deadline),
             true <- Rpc.send_line(port, Messages.initialized_frame()),
             true <- Rpc.send_line(port, %{"method" => "config/read", "id" => @config_read_id, "params" => %{}}),
             {:ok, %{"config" => config}} when is_map(config) <- await_probe_response(port, @config_read_id, deadline),
             true <- Rpc.send_line(port, %{"method" => "model/list", "id" => @model_list_id, "params" => %{}}),
             {:ok, models} <- await_probe_response(port, @model_list_id, deadline) do
          {:ok, Map.put(models, "_settings", Map.take(config, ["model", "model_reasoning_effort"]))}
        else
          {:error, reason} -> {:error, reason}
          _ -> {:error, :effort_metadata_unavailable}
        end
      rescue
        ArgumentError -> {:error, :port_closed}
      after
        try do
          Transport.close(port)
        rescue
          ArgumentError -> :ok
        end

        AppServerPort.stop_port(port, pid)
        flush_port(port)
      end
    end
  end

  defp probe_pid(port, host) do
    case AppServerPort.port_metadata(port, host)[:provider_pid] do
      pid when is_integer(pid) ->
        pid

      pid when is_binary(pid) ->
        case Integer.parse(pid) do
          {value, ""} -> value
          _ -> nil
        end

      _ ->
        nil
    end
  end

  defp open_effort_port("codex", opts) do
    if is_nil(opts[:workspace]) and is_nil(opts[:worker_host]) do
      env = if is_binary(opts[:account]), do: Aiur.Accounts.profile_env("codex", opts[:account]), else: []

      start_local_probe(File.cwd!(), env)
    else
      open_probe_port("codex", opts)
    end
  end

  defp await_probe_response(port, id, deadline), do: await_probe_response(port, id, deadline, "")

  defp await_probe_response(port, id, deadline, pending) do
    remaining = deadline - System.monotonic_time(:millisecond)

    if remaining <= 0 do
      {:error, :response_timeout}
    else
      receive do
        {^port, {:data, {ending, chunk}}} -> handle_probe_chunk(port, id, deadline, pending, ending, chunk)
        {^port, {:exit_status, status}} -> {:error, {:port_exit, status}}
        {:DOWN, _ref, _type, ^port, reason} -> {:error, {:port_exit, reason}}
      after
        remaining -> {:error, :response_timeout}
      end
    end
  end

  defp handle_probe_chunk(_port, _id, _deadline, pending, _ending, chunk) when byte_size(pending) + byte_size(chunk) > @probe_frame_bytes,
    do: {:error, :frame_too_large}

  defp handle_probe_chunk(port, id, deadline, pending, :noeol, chunk), do: await_probe_response(port, id, deadline, pending <> chunk)

  defp handle_probe_chunk(port, id, deadline, pending, :eol, chunk) do
    :ok = Transport.acknowledge(port)

    case Jason.decode(pending <> chunk) do
      {:ok, %{"id" => ^id, "result" => result}} when is_map(result) -> {:ok, result}
      {:ok, %{"id" => ^id, "error" => _error}} -> {:error, :provider_error}
      _ -> await_probe_response(port, id, deadline, "")
    end
  end

  # codex advertises one entry per model; `hidden` entries are the ones its
  # own picker withholds, so aiur withholds them too.
  @doc false
  @spec extract_codex(map()) :: result()
  def extract_codex(%{"data" => data}) when is_list(data) do
    models =
      data
      |> Enum.reject(&(Map.get(&1, "hidden") == true))
      |> Enum.map(&(Map.get(&1, "model") || Map.get(&1, "id")))
      |> Enum.filter(&is_binary/1)

    {:ok, Enum.uniq(models)}
  end

  # The claude app-server reports a full id plus the generic aliases that
  # resolve to it. Both are offered, with the alias first, and the id is
  # reduced to the `model:claude-<variant>` form aiur's registry and labels
  # use (`claude-sonnet-4-6` -> `sonnet-4-6`); `claude --model` accepts
  # either spelling.
  def extract_codex(_payload), do: {:error, {:unexpected_model_list, :codex}}

  @doc false
  @spec extract_claude(map()) :: result()
  def extract_claude(%{"models" => models}) when is_list(models) do
    names =
      Enum.flat_map(models, fn model ->
        aliases = model |> Map.get("aliases", []) |> Enum.filter(&is_binary/1)
        aliases ++ variant_name(Map.get(model, "id"))
      end)

    {:ok, Enum.uniq(names)}
  end

  def extract_claude(_payload), do: {:error, {:unexpected_model_list, :claude}}

  defp variant_name(id) when is_binary(id), do: [String.replace_prefix(id, "claude-", "")]
  defp variant_name(_id), do: []

  # One-shot `initialize` + `model/list` against the backend's app-server.
  # Spawned via `:spawn_executable` (no shell) and always reaped, including
  # on timeout, so a hung CLI can't outlive the wizard.
  @spec probe_app_server(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  defp probe_app_server(family, opts) do
    with {:ok, port} <- open_probe_port(family, opts) do
      try do
        Rpc.send_line(port, Messages.initialize_frame())
        Rpc.send_line(port, %{"method" => "model/list", "id" => @model_list_id, "params" => %{}})
        await_model_list(port, deadline(opts), "")
      after
        close_port(port)
      end
    end
  end

  defp open_probe_port("codex", opts) do
    case opts[:workspace] do
      workspace when is_binary(workspace) -> open_workspace_probe(workspace, opts)
      _ -> if(opts[:account] || opts[:worker_host], do: {:error, :effort_metadata_unavailable}, else: open_default_probe("codex"))
    end
  end

  defp open_probe_port(family, _opts), do: open_default_probe(family)

  defp open_workspace_probe(workspace, opts) do
    host = opts[:worker_host]
    env = if is_binary(opts[:account]), do: Aiur.Accounts.profile_env("codex", opts[:account]), else: []

    with {:ok, workspace} <- AppServerPort.validate_workspace_cwd(workspace, host) do
      start_workspace_probe(workspace, host, env)
    end
  end

  defp start_workspace_probe(workspace, nil, env), do: start_local_probe(workspace, env)

  defp start_workspace_probe(workspace, host, env) do
    AppServerPort.start_port(workspace, host, nil, nil, fn _ -> :ok end, fn _ -> :ok end, env)
  end

  # The relay buffers whole lines, so probe directly to enforce the frame cap.
  defp start_local_probe(workspace, env) do
    callback = fn port ->
      AppServerPort.port_metadata(port)
      :ok
    end

    Adapter.start_port(workspace, CodexConfig.command(), callback, env: env, relay: false, backend: "codex")
  end

  defp open_default_probe(family) do
    with {:ok, executable, args} <- resolve_command(family) do
      port = Port.open({:spawn_executable, executable}, [:binary, :exit_status, :stderr_to_stdout, {:line, @port_line_bytes}, args: args])
      {:ok, port}
    end
  end

  defp await_model_list(port, deadline, buffered) do
    remaining = deadline - System.monotonic_time(:millisecond)

    if remaining <= 0 do
      {:error, :model_list_timeout}
    else
      receive_model_list(port, deadline, buffered, remaining)
    end
  end

  defp receive_model_list(port, deadline, buffered, remaining) do
    receive do
      {^port, {:data, {:eol, chunk}}} ->
        case decode_model_list(buffered <> chunk) do
          :skip -> await_model_list(port, deadline, "")
          resolved -> resolved
        end

      {^port, {:data, {:noeol, chunk}}} ->
        await_model_list(port, deadline, buffered <> chunk)

      {^port, {:exit_status, status}} ->
        {:error, {:model_list_exit, status}}
    after
      remaining -> {:error, :model_list_timeout}
    end
  end

  # Only the matching response id resolves the probe. Anything else on the
  # stream — the initialize reply, notifications, a stderr banner line — is
  # skipped rather than treated as an answer. A JSON-RPC error under our own
  # id ends the probe immediately: a backend whose app-server does not serve
  # `model/list` must not cost the wizard the full timeout.
  defp decode_model_list(line) do
    case Jason.decode(line) do
      {:ok, %{"id" => @model_list_id, "result" => result}} when is_map(result) -> {:ok, result}
      {:ok, %{"id" => @model_list_id, "error" => error}} -> {:error, {:model_list_error, error}}
      _other -> :skip
    end
  end

  defp deadline(opts) do
    System.monotonic_time(:millisecond) + Keyword.get(opts, :timeout_ms, @probe_timeout_ms)
  end

  # Closing the port EOFs the app-server's stdin, which is how both CLIs exit.
  # Lines that had already been queued stay in the caller's mailbox, so they are
  # drained too — otherwise a probe from a long-lived process would leak port
  # messages into its `handle_info`.
  defp close_port(port) do
    if is_pid(port) or Port.info(port), do: Transport.close(port)
    flush_port(port)
  rescue
    ArgumentError -> flush_port(port)
  end

  defp flush_port(port) do
    receive do
      {^port, _payload} -> flush_port(port)
    after
      0 -> :ok
    end
  end

  defp resolve_command(family) do
    case family |> command_for() |> split_command() do
      [] ->
        {:error, {:no_command, family}}

      [exe | args] ->
        case System.find_executable(exe) do
          nil -> {:error, {:cli_unavailable, exe}}
          path -> {:ok, String.to_charlist(path), Enum.map(args, &String.to_charlist/1)}
        end
    end
  end

  defp split_command(command) when is_binary(command), do: String.split(String.trim(command), ~r/\s+/, trim: true)
  defp split_command(_command), do: []

  # `aiur init` is the main caller and reads the backend command from a config
  # that may not exist yet, so an unreadable command is a normal outcome here,
  # not a bug. Same `rescue` shape `Aiur.Init.AgentCli` uses for its own CLI
  # probes: no command means no discovery, never a crashed wizard.
  defp command_for(backend) do
    Config.backend_config(backend)["command"] || get_in(CodingAgent.backends(), [backend, :default_command])
  rescue
    _error -> nil
  end
end
