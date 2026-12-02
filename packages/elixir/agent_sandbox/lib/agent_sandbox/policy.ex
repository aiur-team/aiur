defmodule AgentSandbox.Policy do
  @moduledoc "Validated isolation tier and host capability description."

  @type tier :: :default | :none | :jail | :vm
  @type t :: %__MODULE__{tier: tier(), platform: atom(), fail_closed: boolean()}
  @enforce_keys [:tier, :platform]
  defstruct [:tier, :platform, fail_closed: true]

  @doc "Resolve the backend for a supported isolation tier and platform."
  @spec backend(tier(), atom()) :: {:ok, module()} | {:error, :unsupported_tier | :unsupported_platform}
  def backend(:default, platform) do
    with {:ok, tier} <- default_tier(platform), do: backend(tier, platform)
  end

  def backend(:none, _platform), do: {:ok, AgentSandbox.Launcher.None}
  def backend(:jail, :linux), do: {:ok, AgentSandbox.Launcher.Bubblewrap}
  def backend(:jail, :darwin), do: {:ok, AgentSandbox.Launcher.Seatbelt}
  def backend(:jail, _platform), do: {:error, :unsupported_platform}
  def backend(:vm, _platform), do: {:error, :unsupported_tier}

  @doc "Select jail as the default on supported hosts; unknown hosts fail closed."
  @spec default_tier(atom()) :: {:ok, :jail} | {:error, :unsupported_platform}
  def default_tier(platform) when platform in [:linux, :darwin], do: {:ok, :jail}
  def default_tier(_platform), do: {:error, :unsupported_platform}
end
