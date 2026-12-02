defmodule Aiur.GitHub.AccessSettings do
  @moduledoc false
  @behaviour Aiur.GitHub.Access.SettingsProvider

  alias Aiur.Config
  alias Aiur.Config.Paths
  alias Aiur.Config.Schema.Agent
  alias Aiur.GitHub.{Access, HoldPressure, QueueCost}
  alias Aiur.GitHub.Access.Settings
  alias Aiur.GitHub.AuthPolicy
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.RepoBase
  alias Aiur.Workspace.Layout

  @impl true
  def settings do
    {config, config_error} =
      case Config.settings() do
        {:ok, settings} -> {settings, nil}
        {:error, reason} -> {nil, reason}
      end

    github = if config, do: config.tracker.github, else: %{}
    stable = stable_settings(config, github)
    repo = stable.repo

    %Settings{
      state_root: &decision_root/0,
      budget_dir: &budget_dir/0,
      budget_enabled?: Application.get_env(:aiur, :github_budget_enabled?, true),
      hosted_auth_required?:
        AuthPolicy.hosted_auth_required?(config, %{
          "AIUR_SECRETS_FROM_ENV" => System.get_env("AIUR_SECRETS_FROM_ENV"),
          "AIUR_STATE_PERSISTENT" => System.get_env("AIUR_STATE_PERSISTENT")
        }),
      pat_opted_in?: Aiur.Secrets.truthy?(System.get_env("AIUR_GITHUB_ALLOW_PAT")),
      budget: stable.budget,
      repo: repo,
      config_error: config_error,
      app_account: stable.app_account,
      bot_account: Map.get(github, :bot_account),
      credentials: stable.credentials,
      quota_dir: fn -> quota_dir(repo) end,
      request_log_dir: fn -> request_log_dir(repo) end,
      resource_store_path: &resource_store_path/0,
      probe_dir: if(config_error, do: nil, else: &probe_dir/0),
      cache: %{
        ttls: Application.get_env(:aiur, :github_read_cache_ttls, %{}),
        max_body_bytes: Application.get_env(:aiur, :github_resource_store_max_body_bytes)
      },
      broker_timeout: stable.broker_timeout,
      freshness: Aiur.Webhooks.ModeTable,
      request_taggers: [&QueueCost.tag/1],
      hold_observer: &HoldPressure.record/1,
      write_scope: &Aiur.TestTicketScope.with_write_scope/2,
      poll_owner: Application.get_env(:aiur, :github_poll_owner),
      recovery_target: Application.get_env(:aiur, :github_quota_recovery_target),
      pubsub: Aiur.PubSub
    }
  end

  defp stable_settings(config, github) do
    key = {__MODULE__, :stable}

    case Process.get(key) do
      {^config, %{repo: repo} = stable} when is_binary(repo) ->
        stable

      _ ->
        budget = if is_struct(github), do: plain(github), else: %{}

        stable = %{
          repo: if(config, do: GitHubConfig.repo(config)),
          budget: budget,
          app_account: get_in(budget, [:github_app, :account]),
          credentials: github |> Map.get(:credentials, []) |> Enum.reject(&(&1.enabled == false)) |> Enum.map(&credential/1),
          broker_timeout: broker_timeout(config)
        }

        Process.put(key, {config, stable})
        stable
    end
  end

  defp quota_dir(repo) when is_binary(repo) and repo != "", do: Path.join(RepoBase.repo_path(repo), "github-quota")
  defp quota_dir(_repo), do: nil

  defp request_log_dir(repo), do: if(Application.get_env(:aiur, :env) != :test, do: quota_dir(repo))

  defp probe_dir, do: Config.workspace_root() |> Path.expand() |> Layout.issue_workspace_path("__github_quota_probe__")

  defp budget_dir do
    case System.get_env("AIUR_DEV_TEST_TICKET_IDS") do
      scope when is_binary(scope) ->
        case System.get_env("AIUR_GITHUB_BUDGET_DIR") do
          path when is_binary(path) and path != "" -> Path.expand(path)
          _ -> raise ArgumentError, "AIUR_GITHUB_BUDGET_DIR must name a per-launch sandbox budget directory"
        end

      _ ->
        default_budget_dir(Application.get_env(:aiur, :github_budget_dir))
    end
  end

  defp default_budget_dir(path) when is_binary(path) do
    if String.trim(path) != "", do: Path.expand(path), else: default_budget_dir(nil)
  end

  defp default_budget_dir(_path), do: Path.join(Paths.state_root(), "github-budget")

  defp decision_root do
    case Config.Paths.decision_state_dir() do
      {:ok, dir} -> dir
      {:error, _reason} -> nil
    end
  end

  defp resource_store_path do
    case Application.get_env(:aiur, :github_resource_store_path) do
      path when is_binary(path) and path != "" -> path
      _ -> if dir = decision_root(), do: Path.join(dir, "github_resources.json")
    end
  end

  defp broker_timeout(config) do
    defaults = %Agent{}

    Map.new(Map.keys(%Settings{state_root: nil}.broker_timeout), fn field ->
      value = if config, do: Map.get(config.agent, field)
      {field, if(is_integer(value) and value > 0, do: value, else: Map.fetch!(defaults, field))}
    end)
  end

  defp credential(entry) do
    Access.credential(
      id: entry.id,
      kind: String.to_existing_atom(entry.kind),
      identity: entry.identity,
      token_env: entry.token_env,
      source: if(entry.kind == "app_installation", do: :app, else: :env),
      writes?: entry.writes == true and entry.kind != "human"
    )
  end

  defp plain(value) when is_struct(value), do: value |> Map.from_struct() |> plain()
  defp plain(value) when is_map(value), do: Map.new(value, fn {key, item} -> {key, plain(item)} end)
  defp plain(value) when is_list(value), do: Enum.map(value, &plain/1)
  defp plain(value), do: value
end
