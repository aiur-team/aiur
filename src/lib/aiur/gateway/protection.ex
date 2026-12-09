defmodule Aiur.Gateway.Protection do
  @moduledoc "Checks the machine's protected daemon instance keys at gateway write boundaries."

  alias Aiur.Machine.Settings

  @type refusal :: :protected_instance | :gateway_protection_unavailable

  @spec instance_key() :: String.t() | nil
  def instance_key do
    case Aiur.Identity.instance_key() do
      {:ok, key} -> key
      _missing -> nil
    end
  end

  @spec check_peer(map()) :: :ok | {:error, refusal()}
  def check_peer(peer), do: check_keys([instance_key(), peer.name, peer.instance_key])

  @spec check(String.t() | nil) :: :ok | {:error, refusal()}
  def check(target \\ nil), do: check_keys([instance_key(), target])

  defp check_keys(targets) do
    case Settings.get() do
      {:ok, %{gateway: %{protected_instances: keys}, last_error: nil}} ->
        if Enum.any?(targets, &(&1 in keys)), do: {:error, :protected_instance}, else: :ok

      _invalid ->
        {:error, :gateway_protection_unavailable}
    end
  end

  @spec refusal(String.t() | nil) :: refusal() | nil
  def refusal(target \\ nil) do
    case check(target) do
      :ok -> nil
      {:error, reason} -> reason
    end
  end

  @doc false
  @spec check_cli(String.t(), boolean()) :: 0 | 77 | 78
  def check_cli(target, local?) do
    result = if local?, do: check(target), else: check_keys([target])

    case result do
      :ok ->
        0

      {:error, reason} ->
        IO.puts(:stderr, "aiur: #{reason}: gateway write refused")
        if reason == :protected_instance, do: 77, else: 78
    end
  end
end
