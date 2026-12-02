defmodule Aiur.ControlCLI.Settings do
  @moduledoc false

  import Aiur.ControlCLI.Protocol

  alias Aiur.Config
  alias Aiur.Config.Overrides
  alias Aiur.ControlCall
  alias Aiur.ControlCLI.CallerContext

  @spec set(String.t(), String.t()) :: :ok
  def set(key, json_value) when is_binary(key) and is_binary(json_value) do
    set(key, json_value, [])
  end

  @spec set(String.t(), String.t(), keyword()) :: :ok
  def set(key, json_value, opts) when is_binary(key) and is_binary(json_value) and is_list(opts) do
    guarded("set #{key}", fn ->
      case authorize(opts) do
        {:ok, token} -> set_result(key, json_value, token)
        {:error, reason} -> report_error(key, reason)
      end
    end)
  end

  @spec list(keyword()) :: :ok
  def list(opts \\ []) do
    guarded("set --list", fn -> list_result(Keyword.get(opts, :json, false)) end)
  end

  @spec unset(String.t()) :: :ok
  def unset(key) when is_binary(key) do
    unset(key, [])
  end

  @spec unset(String.t(), keyword()) :: :ok
  def unset(key, opts) when is_binary(key) and is_list(opts) do
    guarded("set --unset #{key}", fn ->
      case authorize(opts) do
        {:ok, token} -> unset_result(key, token)
        {:error, reason} -> report_error(key, reason)
      end
    end)
  end

  defp set_result(key, json_value, token) do
    with {:ok, value} <- decode_value(json_value),
         {:ok, entry} <- Overrides.set(key, value, token) do
      IO.puts("aiur: #{entry.key} set to #{Jason.encode!(entry.value)} (#{entry.applies}; revision #{entry.revision})")
      exit_marker(0)
    else
      {:error, reason} -> report_error(key, reason)
    end
  end

  defp list_result(json?) do
    case Overrides.list() do
      {:ok, entries} ->
        print_entries(entries, json?)
        exit_marker(0)

      {:error, reason} ->
        report_error(nil, reason)
    end
  end

  defp unset_result(key, token) do
    case Overrides.unset(key, token) do
      {:ok, :removed} ->
        IO.puts("aiur: #{key} override removed; YAML value will apply live")
        exit_marker(0)

      {:ok, :not_set} ->
        IO.puts("aiur: #{key} has no runtime override")
        exit_marker(0)

      {:error, reason} ->
        report_error(key, reason)
    end
  end

  defp print_entries(entries, true), do: IO.puts(Jason.encode!(entries))

  defp print_entries([], false), do: IO.puts("No runtime settings are overridden.")

  defp print_entries(entries, false) do
    Enum.each(entries, fn entry ->
      IO.puts(
        "#{entry.key}=#{Jason.encode!(entry.value)} source=#{entry.source} revision=#{entry.revision} " <>
          "actor=#{entry.actor} set_at=#{entry.set_at} build=#{entry.build} applies=#{entry.applies}"
      )
    end)
  end

  defp decode_value(json_value) do
    case Jason.decode(json_value) do
      {:ok, value} -> {:ok, value}
      {:error, error} -> {:error, {:invalid_json, Exception.message(error)}}
    end
  end

  defp report_error(_key, :agent_workspace) do
    control_error("aiur: runtime setting changes are blocked inside agent workspaces")
    exit_marker(1)
  end

  defp report_error(_key, :caller_context_missing) do
    control_error("aiur: runtime setting changes require caller context from the aiur CLI")
    exit_marker(1)
  end

  defp report_error(_key, :operator_token_required) do
    control_error("aiur: runtime setting changes require an operator client token with write scope and the config category, without --peer")
    exit_marker(1)
  end

  defp report_error(key, {:unknown_setting, version}) do
    control_error("aiur: unknown setting on this build (#{version}): #{key}")
    exit_marker(1)
  end

  defp report_error(_key, reason) when reason in [:instance_key_missing, :instance_key_invalid] do
    control_error("aiur: runtime settings require a valid AIUR_INSTANCE_KEY (#{reason})")
    exit_marker(1)
  end

  defp report_error(_key, {:invalid_json, message}) do
    control_error("aiur: setting value must be JSON (#{message})")
    exit_marker(1)
  end

  defp report_error(_key, {:invalid_workflow_config, _message} = reason) do
    control_error("aiur: #{Config.format_config_error(reason)}")
    exit_marker(1)
  end

  defp report_error(_key, reason) do
    control_error("aiur: runtime setting failed (#{inspect(reason)})")
    exit_marker(1)
  end

  defp authorize(opts) do
    token = ControlCall.take_settings_token()

    with {:ok, _actor} <- Overrides.authorize(token),
         :ok <- CallerContext.check(opts) do
      {:ok, token}
    end
  end
end
