defmodule Aiur.ReviewPolicy do
  @moduledoc "Projects review policy configuration for operator and worker surfaces."

  @legacy %{mode: "legacy", source: "built-in", basis: "existing review rules"}

  @spec effective(map(), String.t() | nil) :: map()
  def effective(policy, ticket \\ nil)

  def effective(%{review_policy: %{"mode" => mode, "basis" => basis} = policy}, ticket) do
    case get_in(policy, ["tickets", ticket]) do
      %{"mode" => mode, "basis" => basis} -> %{mode: mode, source: "ticket ##{ticket}", basis: basis}
      _ -> %{mode: mode, source: "repository", basis: basis}
    end
  end

  def effective(_policy, _ticket), do: @legacy

  @spec current(String.t() | nil) :: map()
  def current(ticket \\ nil) do
    case Aiur.Config.settings() do
      {:ok, settings} -> effective(settings.merge_policy, ticket)
      {:error, _} -> %{mode: "unavailable", source: "configuration", basis: "settings unavailable"}
    end
  end

  @spec describe(map()) :: String.t()
  def describe(%{mode: mode, source: source, basis: basis}), do: "#{mode} (#{source}, #{basis})"

  @spec ticket_overrides(map()) :: [{String.t(), map()}]
  def ticket_overrides(%{review_policy: %{"tickets" => tickets}} = policy),
    do: tickets |> Map.keys() |> Enum.sort_by(&String.to_integer/1) |> Enum.map(&{&1, effective(policy, &1)})

  def ticket_overrides(_policy), do: []

  @spec status() :: map()
  def status do
    case Aiur.Config.settings() do
      {:ok, settings} -> %{repository: effective(settings.merge_policy), tickets: Map.new(ticket_overrides(settings.merge_policy))}
      {:error, _} -> %{repository: %{mode: "unavailable", source: "configuration", basis: "settings unavailable"}, tickets: %{}}
    end
  end

  @spec ticket_ref(map(), String.t()) :: String.t() | nil
  def ticket_ref(%{"head" => %{"ref" => ref, "repo" => %{"full_name" => repo}}}, configured_repo) when is_binary(ref) and is_binary(repo) and is_binary(configured_repo) do
    if String.downcase(repo) == String.downcase(configured_repo), do: ref
  end

  def ticket_ref(_pr, _repo), do: nil

  @doc false
  @spec resolve_repository(map()) :: map()
  def resolve_repository(%Aiur.Config.Schema{tracker: %{github: %{repo: nil}}} = settings),
    do: put_in(settings.tracker.github.repo, Aiur.GitHub.Config.repo(settings))

  def resolve_repository(settings), do: settings

  @spec configured?(map()) :: boolean()
  def configured?(policy), do: is_map(Map.get(policy, :review_policy))
end
