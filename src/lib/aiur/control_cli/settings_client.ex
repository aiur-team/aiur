defmodule Aiur.ControlCLI.SettingsClient do
  @moduledoc false

  # Read the credential on the client so it never appears in an RPC expression
  # or the release process arguments.
  @spec run([String.t()]) :: :ok
  def run([expression]) do
    target = String.to_atom(System.fetch_env!("RELEASE_NODE"))
    name = String.to_atom("aiur-settings-#{System.pid()}@127.0.0.1")
    token = System.get_env("AIUR_CLIENT_TOKEN")
    System.delete_env("AIUR_CLIENT_TOKEN")

    with {:ok, _pid} <- Node.start(name, name_domain: :longnames, dist_listen: false),
         :ok <- :rpc.call(target, Aiur.ControlCall, :run_local, [expression, token], :infinity) do
      :ok
    else
      {:badrpc, :nodedown} -> raise "runtime settings RPC could not connect to the daemon"
      _ -> raise "runtime settings RPC failed; check that the CLI and daemon are on the same build"
    end
  end
end
