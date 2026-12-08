defmodule Aiur.Accounts.Identity do
  @moduledoc """
  Which registered accounts sign in as the same login (#8806). Two profiles of
  one login share one quota, so polling and selection use one of them.
  """

  alias Aiur.Accounts.Availability
  alias Aiur.Accounts.Shims.{Claude, Codex}

  @doc """
  Maps `{harness, name}` of every later entry of a login to the name that is kept.

  `preferred` is the configured order. Names it omits come after it, `default`
  first and then by name. An account with no readable identity never matches,
  nor does one that is signed out or failing: it must not hide a working profile
  of the same login, and stays polled so its recovery is seen.
  """
  @spec duplicates([map()], (String.t() -> [String.t()])) :: %{{String.t(), String.t()} => String.t()}
  def duplicates(accounts, preferred) do
    accounts
    |> Enum.group_by(&Map.get(&1, :harness))
    |> Enum.flat_map(fn {harness, group} -> harness_duplicates(harness, group, preferred.(harness)) end)
    |> Map.new()
  end

  @doc "`names` with one entry per login, keeping the first of each."
  @spec unique([String.t()], [map()]) :: [String.t()]
  def unique([_, _ | _] = names, accounts) do
    selected = Enum.filter(accounts, &(&1.name in names))
    duplicates = duplicates(selected, fn _harness -> names end)
    Enum.reject(names, fn name -> Enum.any?(duplicates, &match?({{_harness, ^name}, _kept}, &1)) end)
  end

  def unique(names, _accounts), do: names

  defp harness_duplicates(harness, accounts, preferred) do
    accounts
    |> Enum.reject(&(is_binary(harness) and Availability.unavailable?(harness, &1.name)))
    |> Enum.sort_by(&{Enum.find_index(preferred, fn name -> name == &1.name end) || length(preferred), &1.name != "default", &1.name})
    |> Enum.map(&{&1.name, key(&1)})
    |> Enum.reject(fn {_name, key} -> is_nil(key) end)
    |> Enum.group_by(&elem(&1, 1), &elem(&1, 0))
    |> Enum.flat_map(fn {_key, [kept | later]} -> Enum.map(later, &{{harness, &1}, kept}) end)
  end

  # One email can hold seats in several organizations, and one ChatGPT workspace
  # id covers several users, so the login is the pair.
  defp key(%{harness: "claude", profile_dir: dir}) do
    case Claude.identity(dir) do
      %{"email" => email} = identity -> {email, identity["organization"]}
      _unknown -> nil
    end
  end

  defp key(%{harness: "codex", profile_dir: dir}) do
    case Codex.identity(dir) do
      identity when map_size(identity) > 0 -> {identity["email"], identity["account_id"]}
      _unknown -> nil
    end
  end

  defp key(_account), do: nil
end
