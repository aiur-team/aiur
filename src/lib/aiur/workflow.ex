defmodule Aiur.Workflow do
  @moduledoc """
  Loads workflow configuration and the agent prompt from the aiur config file.

  Config lives in a `.aiur/` folder (`.aiur/config`). The file is pure YAML. An optional
  `prompt_file:` key points at a markdown Liquid template (resolved relative to
  the config file's directory) that becomes the per-repo agent prompt. When
  `prompt_file:` is absent the prompt falls back to the built-in default template.
  """

  alias Aiur.Config.{Overrides, SkillsMapping, WorkflowFile}

  require Logger

  alias Aiur.Project.Context
  alias Aiur.WorkflowStore

  @aiur_dir ".aiur"
  @config_basename "config"
  @legacy_config_file_name ".aiurconfig"

  # Per-process config-path override, pinned by `set_workflow_file_path/1,2`
  # and dropped by `clear_workflow_file_path/0,1`. Lives in the process
  # dictionary so it is scoped to the process that set it and dies with it.
  @workflow_file_path_override_key :workflow_file_path_override

  @doc """
  The active config path, by precedence: a per-process override (pinned by
  `set_workflow_file_path/1,2`), then the current project's config path (`Aiur.Project.Context`), then the
  VM-global `:workflow_file_path` app
  env, then run-folder discovery.

  The per-process override is what makes the path injectable per test (#2287).
  The path used to live only in the VM-global app env, so every concurrent
  `use Aiur.TestSupport` case re-pointed the same global key from its `setup` —
  one test's write-then-read could observe another test's config. A process
  that calls `set_workflow_file_path/1,2` now pins its own view in its process
  dictionary, so its reads stay stable even while a sibling test clobbers the
  global env. The override is process-scoped and dies with the process, so
  background workers and teardown processes never inherit a test's pin.
  """
  @spec workflow_file_path() :: Path.t()
  def workflow_file_path do
    Process.get(@workflow_file_path_override_key) ||
      project_config_path() ||
      Application.get_env(:aiur, :workflow_file_path) ||
      detect_run_folder_config()
  end

  defp project_config_path do
    case Context.current() do
      %Aiur.Project{config_path: path} -> path
      nil -> nil
    end
  end

  @doc """
  Resolve the config path by precedence: repo-local `./.aiur/config`, then global
  `~/.aiur/config`. A legacy `.aiurconfig` at either level is detected only to
  raise an actionable error before a broader fallback can silently take over.
  When no config exists, returns repo-local `./.aiur/config` so the caller points
  at the canonical layout. A global config carries no repo —
  `Aiur.GitHub.Config.repo/0` auto-detects it from the cwd's git remote.
  """
  @spec detect_run_folder_config() :: Path.t()
  def detect_run_folder_config do
    resolve_config_path(config_path_candidates())
  end

  @doc false
  @spec config_path_candidates() :: [Path.t(), ...]
  def config_path_candidates do
    cwd = File.cwd!()
    home = home_dir()

    [
      Path.join([cwd, @aiur_dir, @config_basename]),
      Path.join(cwd, @legacy_config_file_name),
      Path.join([home, @aiur_dir, @config_basename]),
      Path.join(home, @legacy_config_file_name)
    ]
  end

  # Read HOME at call time rather than via `Path.expand("~")`, which resolves
  # the home the VM captured at boot and ignores any later `System.put_env`.
  # The test helper sandboxes HOME precisely so a suite run cannot discover the
  # developer's real `~/.aiur/config` — with the cached expansion that sandbox
  # silently did nothing, and background pollers issued real tracker requests
  # against whatever account the developer had configured.
  defp home_dir do
    case System.get_env("HOME") do
      home when is_binary(home) and home != "" -> home
      _unset -> Path.expand("~")
    end
  end

  @doc false
  @spec resolve_config_path([Path.t(), ...]) :: Path.t()
  def resolve_config_path([repo_config, repo_legacy, global_config, global_legacy]) do
    cond do
      File.regular?(repo_config) -> repo_config
      File.regular?(repo_legacy) -> raise_legacy_config!(repo_legacy)
      File.regular?(global_config) -> global_config
      File.regular?(global_legacy) -> raise_legacy_config!(global_legacy)
      true -> repo_config
    end
  end

  def resolve_config_path([default | _] = candidates) do
    Enum.find(candidates, default, &File.regular?/1)
  end

  defp raise_legacy_config!(legacy), do: raise(ArgumentError, legacy_config_error(legacy))

  @doc """
  Points the config path at `path`, both in the calling process (a per-process
  override) and in the VM-global `:workflow_file_path` app env.

  The app-env write keeps the historical production contract — the `WorkflowStore`
  and other processes resolve the path from the global env — while the
  process-scoped write keeps the calling process's own reads stable against a
  concurrent re-pointing of the global env (the #2287 test race). The override
  is scoped to the calling process and dies with it.

  Accepts `reload: false` to move the path without forcing the shared
  `WorkflowStore` cache to reload — used when the caller deliberately wants to
  leave the store's cache pointing at the previous path (exercising the #2133
  read fence) or when the store should reload from disk on its own poll.
  """
  @spec set_workflow_file_path(Path.t()) :: :ok
  @spec set_workflow_file_path(Path.t(), keyword()) :: :ok
  def set_workflow_file_path(path, opts \\ []) when is_binary(path) do
    Process.put(@workflow_file_path_override_key, path)
    Application.put_env(:aiur, :workflow_file_path, path)
    if Keyword.get(opts, :reload, true), do: maybe_reload_store()
    :ok
  end

  @doc """
  Removes the per-process config-path override and the VM-global
  `:workflow_file_path` app env, restoring run-folder discovery.

  Accepts `reload: false` to skip forcing the shared `WorkflowStore` cache
  reload, mirroring `set_workflow_file_path/2`.
  """
  @spec clear_workflow_file_path() :: :ok
  @spec clear_workflow_file_path(keyword()) :: :ok
  def clear_workflow_file_path(opts \\ []) do
    Process.delete(@workflow_file_path_override_key)
    Application.delete_env(:aiur, :workflow_file_path)
    if Keyword.get(opts, :reload, true), do: maybe_reload_store()
    :ok
  end

  @type loaded_workflow :: %{
          config: map(),
          prompt: String.t(),
          prompt_template: String.t()
        }

  @spec current() :: {:ok, loaded_workflow()} | {:error, term()}
  def current do
    case Process.whereis(WorkflowStore) do
      pid when is_pid(pid) ->
        WorkflowStore.current()

      _ ->
        load()
    end
  end

  @doc """
  Like `current/0`, but also returns the `WorkflowStore` generation the value
  came from — or `:unknown` when the store is not running and the config was
  read straight from disk. Callers use the generation to memoize derived work
  (see `Aiur.Config.settings/0`) without re-deriving it on every read.
  """
  @spec current_with_generation() :: {:ok, loaded_workflow(), pos_integer() | :unknown} | {:error, term()}
  def current_with_generation do
    case Process.whereis(WorkflowStore) do
      pid when is_pid(pid) ->
        WorkflowStore.current_with_generation()

      _ ->
        with {:ok, workflow} <- load(), do: {:ok, workflow, :unknown}
    end
  end

  @doc false
  @spec current_with_cache_identity() ::
          {:ok, loaded_workflow(), pos_integer() | :unknown, reference() | :unknown} | {:error, term()}
  def current_with_cache_identity do
    case Process.whereis(WorkflowStore) do
      pid when is_pid(pid) ->
        WorkflowStore.current_with_cache_identity()

      _ ->
        with {:ok, workflow} <- load(), do: {:ok, workflow, :unknown, :unknown}
    end
  end

  @spec load() :: {:ok, loaded_workflow()} | {:error, term()}
  def load do
    load(workflow_file_path())
  end

  @doc false
  @spec load_base() :: {:ok, loaded_workflow()} | {:error, term()}
  def load_base, do: load_base(workflow_file_path())

  @doc """
  Parses config content that the caller has already read, as if it had been
  loaded from `path`.

  A caller that must pair the loaded workflow with a freshness stamp derived
  from the *same* bytes reads the file once and calls this, rather than calling
  `load/1` and re-reading the file to stamp it. See
  `Aiur.WorkflowStore.load_state/2`.
  """
  @spec parse_config(binary(), Path.t()) :: {:ok, loaded_workflow()} | {:error, term()}
  def parse_config(content, path), do: WorkflowFile.parse_config(content, path, &inherit_global_skills/2)

  @spec load(Path.t()) :: {:ok, loaded_workflow()} | {:error, term()}
  def load(path) when is_binary(path) do
    with {:ok, workflow} <- load_base(path), do: Overrides.apply(workflow)
  end

  @doc false
  @spec load_base(Path.t()) :: {:ok, loaded_workflow()} | {:error, term()}
  def load_base(path), do: WorkflowFile.load(path, &inherit_global_skills/2)

  @spec legacy_config_path?(Path.t()) :: boolean()
  defdelegate legacy_config_path?(path), to: WorkflowFile

  @spec legacy_config_error(Path.t()) :: String.t()
  defdelegate legacy_config_error(path), to: WorkflowFile

  @spec resolved_prewarm_file_path(Path.t()) :: Path.t() | nil
  defdelegate resolved_prewarm_file_path(path), to: WorkflowFile

  @spec resolved_prompt_file_path(Path.t()) :: Path.t() | nil
  defdelegate resolved_prompt_file_path(path), to: WorkflowFile

  @spec resolved_hooks_file_path(Path.t()) :: Path.t() | nil
  defdelegate resolved_hooks_file_path(path), to: WorkflowFile

  # `agent.skills` is the one key a project config inherits from the global
  # `~/.aiur/config` (#7870); every other key still comes from one file. A global
  # file that cannot be read, parsed or validated contributes nothing (invalid
  # skills log a warning naming the global path): it is not the active config,
  # so it must not stop the project from loading.
  # ponytail: the global file is read when the project config (re)loads; an edit
  # to the global file alone takes effect on the next project reload or restart.
  defp inherit_global_skills(config, path) do
    global_path = Path.join([home_dir(), @aiur_dir, @config_basename])

    with false <- Path.expand(path) == Path.expand(global_path),
         agent when is_map(agent) or is_nil(agent) <- config["agent"],
         {:ok, content} <- File.read(global_path),
         {:ok, %{"agent" => %{"skills" => %{} = global_skills}}} <- WorkflowFile.yaml_to_map(content),
         :ok <- global_skills_valid(global_skills, global_path) do
      agent = agent || %{}
      Map.put(config, "agent", Map.put(agent, "skills", SkillsMapping.merge(global_skills, agent["skills"])))
    else
      _no_global_skills -> config
    end
  end

  defp global_skills_valid(global_skills, global_path) do
    with {:error, reason} <- SkillsMapping.validate(global_skills) do
      Logger.warning("Ignoring agent.skills in #{global_path}: #{reason}")
      :error
    end
  end

  defp maybe_reload_store do
    if Process.whereis(WorkflowStore) do
      _ = WorkflowStore.force_reload()
    end

    :ok
  end
end
