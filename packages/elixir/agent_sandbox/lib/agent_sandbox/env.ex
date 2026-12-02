defmodule AgentSandbox.Env do
  @moduledoc "Filter inherited environment variables through an explicit allowlist."

  @type env :: [{String.t(), String.t()}]
  @type port_env :: [{charlist(), charlist() | false}]

  @doc """
  Keep only allowlisted names from an environment snapshot. Duplicate names use
  the last value and output is sorted by variable name.
  """
  @spec allowlist(env(), [String.t()]) :: env()
  def allowlist(env, names) when is_list(env) and is_list(names) do
    allowed = MapSet.new(names)

    env
    |> Enum.filter(fn {name, _value} -> MapSet.member?(allowed, name) end)
    |> Enum.reduce(%{}, fn {name, value}, acc -> Map.put(acc, name, value) end)
    |> Enum.map(fn {name, value} -> {name, value} end)
    |> Enum.sort_by(&elem(&1, 0))
  end

  @doc """
  Build a Port environment that admits only explicit entries and unsets every
  inherited name absent from them.
  """
  @spec port_env(env(), port_env()) :: port_env()
  def port_env(inherited, explicit) when is_list(inherited) and is_list(explicit) do
    explicit_names = MapSet.new(Enum.map(explicit, fn {name, _value} -> to_string(name) end))

    unset =
      inherited
      |> Enum.map(fn {name, _value} -> to_string(name) end)
      |> Enum.uniq()
      |> Enum.reject(&MapSet.member?(explicit_names, &1))
      |> Enum.map(&{String.to_charlist(&1), false})

    (unset ++ explicit)
    |> Map.new(fn {name, value} -> {to_string(name), normalize_value(value)} end)
    |> Enum.map(fn {name, value} -> {String.to_charlist(name), normalize_value(value)} end)
    |> Enum.sort_by(&elem(&1, 0))
  end

  @doc "Build a Bash prefix that unsets inherited names outside a validated allowlist."
  @spec shell_unset_prefix([String.t()]) :: String.t()
  def shell_unset_prefix(names) when is_list(names) do
    valid_names = Enum.filter(names, &(is_binary(&1) and Regex.match?(~r/\A[A-Za-z_][A-Za-z0-9_]*\z/, &1)))

    "for aiur_env_name in $(compgen -e); do\n" <>
      "  case \"$aiur_env_name\" in #{Enum.join(valid_names, "|")}) ;;\n" <>
      "    *) unset \"$aiur_env_name\" ;;\n" <>
      "  esac\ndone\nunset aiur_env_name\n"
  end

  defp normalize_value(false), do: false
  defp normalize_value(value) when is_binary(value), do: String.to_charlist(value)
  defp normalize_value(value) when is_list(value), do: value
end
