defmodule AgentSandbox.Launcher.None do
  @moduledoc false
  @behaviour AgentSandbox.Launcher

  @impl true
  def available?, do: true

  @impl true
  def wrap(%{argv: argv}) when is_list(argv), do: {:ok, argv}
end
