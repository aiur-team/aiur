defmodule Aiur.Gateway.Capabilities do
  @moduledoc false

  alias Aiur.Machine.Settings

  @spec advertised() :: [String.t()]
  def advertised do
    case Settings.get() do
      {:ok, settings} -> configured(settings.gateway)
      {:error, _} -> []
    end
  end

  @spec configured(map()) :: [String.t()]
  def configured(gateway), do: Map.get(gateway, :capabilities, [])

  @spec valid?(term()) :: boolean()
  def valid?(list) when is_list(list) do
    length(list) <= 32 and Enum.all?(list, &valid_capability?/1)
  end

  def valid?(_), do: false

  @spec requirements(map()) :: [String.t()]
  def requirements(issue) do
    for label <- Map.get(issue, :labels) || [],
        "requires:" <> requirement <- [String.downcase(to_string(label))],
        uniq: true,
        do: requirement
  end

  defp valid_capability?(value) when is_binary(value), do: Regex.match?(~r/\A(?:assets|capability):[a-z0-9][a-z0-9_-]{0,28}\z/, value)
  defp valid_capability?(_), do: false
end
