defmodule Aiur.AgentGitHubGuard.RemoteInstall do
  @moduledoc """
  Builds the install script an SSH worker runs to receive the agent guards.
  """

  alias Aiur.{AgentCommandInstaller, AgentGitHubGuard}

  @doc "The shell script that installs `scripts` and the agent support directories into `workspace`."
  @spec script(Path.t(), Path.t(), [{String.t(), String.t()}], keyword()) :: String.t()
  def script(workspace, relative_bin_dir, scripts, opts) when is_binary(workspace) do
    install_script = AgentCommandInstaller.remote_install_script(workspace, relative_bin_dir, scripts)

    # Remote workers get the same empty agent-private `GH_CONFIG_DIR`; without
    # it an SSH-launched agent still reaches the remote host's `~/.config/gh`.
    # The symlink refusal mirrors `ensure_gh_config_dir/1` — `mkdir -p` alone
    # would succeed against an agent-planted symlink to the operator's config —
    # and the launch fails loudly rather than exporting a variable that points
    # somewhere the agent controls.
    config_dir = Aiur.Shell.escape(AgentGitHubGuard.gh_config_dir(workspace))
    quota_dir = Aiur.Shell.escape(AgentGitHubGuard.quota_dir(workspace))

    remove_legacy_token =
      if remote_install?(opts),
        do: "rm -f \"$HOME/.aiur/github-budget/agent-token\" 2>/dev/null || { echo 'legacy agent GitHub credential could not be removed' >&2; exit 73; }\n",
        else: ""

    install_script <>
      "\nif [ -L #{config_dir} ] || { [ -e #{config_dir} ] && [ ! -d #{config_dir} ]; }; then\n" <>
      "  echo 'unsafe agent gh config dir' >&2\n  exit 73\nfi\n" <>
      "mkdir -p #{config_dir} || { echo 'agent gh config dir is unavailable' >&2; exit 73; }\n" <>
      "if [ -L #{quota_dir} ] || { [ -e #{quota_dir} ] && [ ! -d #{quota_dir} ]; }; then\n" <>
      "  echo 'unsafe agent quota dir' >&2\n  exit 73\nfi\n" <>
      "mkdir -p #{quota_dir} || { echo 'agent quota dir is unavailable' >&2; exit 73; }\n" <>
      remove_legacy_token
  end

  defp remote_install?(opts) do
    case Keyword.get(opts, :remote_host) do
      host when is_binary(host) and host != "" -> true
      _local_or_unknown -> false
    end
  end
end
