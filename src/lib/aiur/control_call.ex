defmodule Aiur.ControlCall do
  @moduledoc """
  Parses and runs the literal control expressions accepted by remote clients.

  Input is never evaluated. The AST walker admits only literals and the single
  `Base.decode64!/1` constructor used by the CLI engine.
  """

  alias Aiur.ControlCall.Allowlist
  alias Aiur.ControlCall.Literal
  alias Aiur.ControlCall.Project

  @call_type "aiur.control.call"
  @call_version 2
  @accepted_call_versions [1, 2]
  @result_type "aiur.control.result"
  @result_version 1
  @actor_key {__MODULE__, :actor}
  @settings_token_key {__MODULE__, :settings_token}
  @exit_marker "__AIUR_CONTROL_EXIT__:"
  @error_marker "__AIUR_CONTROL_ERROR__:"

  @spec call_type() :: binary()
  def call_type, do: @call_type

  @spec call_version() :: pos_integer()
  def call_version, do: @call_version

  @spec accepted_call_versions() :: [pos_integer()]
  def accepted_call_versions, do: @accepted_call_versions

  @spec result_type() :: binary()
  def result_type, do: @result_type

  @spec result_version() :: pos_integer()
  def result_version, do: @result_version

  @spec parse(binary(), keyword()) :: {:ok, map()} | {:error, atom() | tuple()}
  def parse(expression, opts \\ [])

  def parse(expression, opts) when is_binary(expression) do
    _ = Allowlist.entries()

    with {:ok, ast} <- parse_ast(expression),
         {:ok, segments, function, raw_args} <- call_ast(ast),
         :ok <- grants_local(segments, function, opts),
         {:ok, project, hint, raw_args} <- split_project(segments, function, raw_args),
         raw_args = drop_selector_arg(segments, function, raw_args, project, hint),
         {:ok, entry} <- allowlisted(segments, function, length(raw_args)),
         scoped? = project_scoped?(segments, function, raw_args),
         :ok <- project_applies(scoped?, project),
         :ok <- Literal.validate_raw_option_keys(entry, raw_args),
         {:ok, args} <- Literal.convert(raw_args),
         :ok <- Literal.validate_arguments(entry, args),
         :ok <- remote_options(args, opts),
         category <- category(entry, args, opts),
         scope when scope in [:read, :write, :deny] <- Allowlist.scope_of(category),
         :ok <- allow_remote(scope, opts),
         :ok <- max_scope(scope, Keyword.get(opts, :max_scope, :write)) do
      module = Module.concat(segments)
      {:ok, %{module: module, function: function, args: args, scope: scope, category: category, project: scoped? && {project, hint}, remote: Keyword.get(opts, :remote, false)}}
    else
      {:error, _} = error -> error
      {:unknown_atom, name} -> {:error, {:unknown_on_build, name}}
      _ -> {:error, :non_literal_argument}
    end
  rescue
    _error -> {:error, :parse_error}
  end

  def parse(_expression, _opts), do: {:error, :parse_error}

  @spec run(map(), pos_integer(), binary(), String.t() | nil) :: {:ok, binary()} | {:error, :timeout}
  def run(call, timeout_ms, actor, settings_token \\ nil), do: run_validated(call, timeout_ms, actor, remote: true, settings_token: settings_token)

  @doc false
  @spec run_local(String.t(), String.t() | nil) :: :ok
  def run_local(expression, settings_token \\ nil) do
    case parse(expression, remote: false) do
      {:ok, call} ->
        case run_validated(call, 3_600_000, actor(), remote: false, settings_token: settings_token) do
          {:ok, output} -> IO.write(output)
          {:error, reason} -> IO.write("__AIUR_CONTROL_ERROR__:control call failed: #{inspect(reason)}\n__AIUR_CONTROL_EXIT__:1\n")
        end

      {:error, reason} ->
        IO.write("__AIUR_CONTROL_ERROR__:control call refused: #{inspect(reason)}\n__AIUR_CONTROL_EXIT__:64\n")
    end
  end

  defp run_validated(%{module: module, function: function, args: args, scope: scope} = call, timeout_ms, actor, opts)
       when is_atom(module) and is_atom(function) and is_list(args) and is_integer(timeout_ms) and timeout_ms >= 0 and is_binary(actor) do
    :ok = validate_run_call(module, function, args, scope, opts)
    task = Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn -> execute(call, actor, opts[:settings_token]) end)
    task |> Task.yield(timeout_ms) |> run_result(task, scope)
  end

  @spec put_actor(binary()) :: binary()
  def put_actor(actor) when is_binary(actor), do: Process.put(@actor_key, actor)

  @spec actor() :: binary()
  def actor do
    Process.get(@actor_key, "local:" <> (System.get_env("USER") || "unknown"))
  end

  @doc false
  @spec take_settings_token() :: String.t() | nil
  def take_settings_token, do: Process.delete(@settings_token_key)

  @doc false
  @spec settings_mutation?(map()) :: boolean()
  def settings_mutation?(%{module: Aiur.AgentControlCLI, function: function}), do: function in [:set_setting, :unset_setting]
  def settings_mutation?(_call), do: false

  defp parse_ast(expression) do
    case Code.string_to_quoted(expression, existing_atoms_only: true, columns: true) do
      {:ok, ast} ->
        {:ok, ast}

      {:error, {_location, message, token}} ->
        detail = IO.iodata_to_binary([message, token])

        case Regex.run(~r/unsafe atom does not exist: ([^\s]+)/, detail) do
          [_, name] -> {:unknown_atom, name}
          _ -> {:error, :parse_error}
        end
    end
  end

  defp call_ast({{:., _, [{:__aliases__, _, segments}, function]}, _, args}) when is_atom(function) and is_list(args), do: {:ok, segments, function, args}
  defp call_ast(_ast), do: {:error, :not_allowlisted}

  # Grant changes are local to the receiving gateway: named here so the refusal is explicit and audited.
  @grants_local_module [:Aiur, :Gateway, :Cli]
  @grants_local_functions [:grant, :revoke, :trust]
  defp grants_local(@grants_local_module, function, opts) when function in @grants_local_functions do
    if Keyword.get(opts, :remote, false), do: {:error, :grants_are_local}, else: :ok
  end

  defp grants_local(_segments, _function, _opts), do: :ok

  defp allowlisted(segments, function, arity) do
    case Allowlist.fetch(segments, function, arity) do
      {:ok, entry} ->
        {:ok, entry}

      :error ->
        if segments in allowed_modules(), do: {:error, {:unknown_on_build, Atom.to_string(function)}}, else: {:error, :not_allowlisted}
    end
  end

  defp allowed_modules do
    Allowlist.entries() |> Map.keys() |> Enum.map(&elem(&1, 0)) |> Enum.uniq()
  end

  defp remote_options(args, opts) do
    if Keyword.get(opts, :remote, false) do
      forbidden = [:who, :actor, :set_by, :owner]
      has_identity? = Enum.any?(args, &contains_keys?(&1, forbidden))
      has_env? = Enum.any?(args, &contains_keys?(&1, [:env]))
      if has_identity? or has_env?, do: {:error, :option_not_allowed}, else: :ok
    else
      :ok
    end
  end

  defp contains_keys?(value, keys) when is_list(value) do
    (Keyword.keyword?(value) and Enum.any?(value, fn {key, nested} -> key in keys or contains_keys?(nested, keys) end)) or
      Enum.any?(value, &contains_keys?(&1, keys))
  end

  defp contains_keys?({_key, value}, keys), do: contains_keys?(value, keys)
  defp contains_keys?(_value, _keys), do: false

  defp category(entry, args, opts), do: Allowlist.category(entry.class, args, Keyword.get(opts, :remote, true))

  defp allow_remote(:deny, opts) do
    if Keyword.get(opts, :remote, true), do: {:error, :denied_remote}, else: :ok
  end

  defp allow_remote(_scope, _opts), do: :ok
  defp max_scope(:write, :read), do: {:error, :scope_exceeds_max}
  defp max_scope(_scope, scope) when scope in [:read, :write], do: :ok
  defp max_scope(_scope, _max), do: {:error, :scope_exceeds_max}

  defp validate_run_call(module, function, args, scope, opts) do
    segments = Allowlist.entries() |> Map.keys() |> Enum.map(&elem(&1, 0)) |> Enum.find(&(Module.concat(&1) == module))
    validate_run_entry(segments, function, args, scope, opts)
  end

  defp validate_run_entry(nil, _function, _args, _scope, _opts), do: unauthorized_call()

  defp validate_run_entry(segments, function, args, scope, opts) do
    with {:ok, entry} <- Allowlist.fetch(segments, function, length(args)),
         :ok <- Literal.validate_arguments(entry, args),
         :ok <- remote_options(args, opts),
         true <- Allowlist.scope_of(category(entry, args, opts)) == scope and scope in [:read, :write] do
      :ok
    else
      _ -> unauthorized_call()
    end
  end

  defp unauthorized_call, do: raise(ArgumentError, "control call is not authorized by the allowlist")

  defp run_result({:ok, output}, _task, _scope), do: {:ok, output}
  defp run_result({:exit, _reason}, _task, _scope), do: {:ok, failure_output("control call task exited")}

  defp run_result(nil, task, scope) do
    if scope == :read, do: Task.shutdown(task, :brutal_kill), else: Task.ignore(task)
    {:error, :timeout}
  end

  # Config provenance can inspect configured projects whose trees are stopped.
  defp split_project([:Aiur, :ControlCLI, :ConfigExplain], :explain, raw_args), do: {:ok, :embedded, nil, raw_args}
  defp split_project(_segments, _function, raw_args), do: Project.split_raw(raw_args)

  # For positional-only calls, the CLI appends a selector-only keyword.
  # Keep it when it belongs to an allowlisted keyword-taking arity.
  defp drop_selector_arg(segments, function, raw_args, project, hint) when is_binary(project) or is_binary(hint) do
    if List.last(raw_args) == [] and not keyword_entry?(segments, function, length(raw_args)), do: Enum.drop(raw_args, -1), else: raw_args
  end

  defp drop_selector_arg(_segments, _function, raw_args, _project, _hint), do: raw_args

  defp keyword_entry?(segments, function, arity) do
    case Allowlist.fetch(segments, function, arity) do
      {:ok, %{positional: positional}} -> List.last(positional) == :keyword
      :error -> false
    end
  end

  defp project_scoped?([:Aiur, :AgentControlCLI], function, [:all]) when function in [:pause, :resume], do: false
  defp project_scoped?(segments, function, _args), do: {segments, function} in Project.project_scoped()

  defp project_applies(false, project) when is_binary(project), do: {:error, :project_not_applicable}
  defp project_applies(_scoped?, _project), do: :ok

  defp activate_project({:embedded, nil}), do: :ok
  defp activate_project({project, hint}), do: Project.activate(project, hint)
  defp activate_project(_gateway_scoped), do: :ok

  defp execute(%{module: module, function: function, args: args} = call, actor, settings_token) do
    {:ok, io} = StringIO.open("")
    previous = Process.group_leader()
    Process.group_leader(self(), io)
    put_actor(actor)
    # Only a parsed remote (gateway) call may omit caller_cwd; see ControlCLI.Settings.
    Process.put(:aiur_control_remote_call, Map.get(call, :remote, false))
    if settings_mutation?(call), do: Process.put(@settings_token_key, settings_token)

    try do
      case activate_project(Map.get(call, :project)) do
        :ok ->
          apply(module, function, args)
          {_input, output} = StringIO.contents(io)
          output

        {:error, message} ->
          finish_failure(io, message, 64)
      end
    rescue
      error -> finish_failure(io, Exception.message(error))
    catch
      kind, reason -> finish_failure(io, "#{kind}: #{inspect(reason)}")
    after
      Process.group_leader(self(), previous)
      StringIO.close(io)
    end
  end

  defp finish_failure(io, reason, code \\ 1) do
    {_input, output} = StringIO.contents(io)
    output <> @error_marker <> one_line(reason) <> "\n" <> @exit_marker <> "#{code}\n"
  end

  defp failure_output(reason), do: @error_marker <> reason <> "\n" <> @exit_marker <> "1\n"
  defp one_line(reason), do: reason |> to_string() |> String.replace(~r/\s+/, " ") |> String.slice(0, 300)
end
