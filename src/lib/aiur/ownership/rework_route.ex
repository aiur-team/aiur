defmodule Aiur.Ownership.ReworkRoute do
  @moduledoc "Selects the owner that should receive a rework request."

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Ownership
  alias Aiur.Ownership.{ExternalClaims, GitHubRef, Lease, Record}

  @spec owner(String.t(), keyword()) :: :local | {:managed, Record.t(), :local | :remote} | {:error, term()}
  def owner(ticket, opts \\ []) do
    if Keyword.get_lazy(opts, :ownership_enabled, &Ownership.enabled?/0) do
      repo = Keyword.get_lazy(opts, :repo, &GitHubConfig.repo/0)
      if is_binary(repo), do: read_owner(repo, ticket, opts), else: {:error, :no_repository}
    else
      :local
    end
  end

  defp read_owner(repo, ticket, opts) do
    read = Keyword.get(opts, :read_fun, &GitHubRef.read/3)

    case read.(repo, ticket, []) do
      {:ok, %{record: %Record{} = record}} ->
        case ExternalClaims.matching_record(record, repo, ticket) do
          :ok -> route_matched(record, opts)
          {:error, reason} -> {:error, reason}
        end

      {:ok, _unowned} ->
        {:error, :unowned}

      {:unknown, reason} ->
        {:error, {:ownership_unknown, reason}}
    end
  end

  defp route_matched(%Record{state: "owned"} = record, opts), do: route(record, opts)
  defp route_matched(_record, _opts), do: {:error, :unowned}

  defp route(record, opts) do
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)

    cond do
      Lease.expired?(record, now) -> {:error, :owner_lease_expired}
      local?(record, opts) -> {:managed, record, :local}
      true -> {:managed, record, :remote}
    end
  end

  defp local?(record, opts) do
    identity = Keyword.get_lazy(opts, :identity, &identity/0)
    identity == {record.gateway_id, record.daemon_key}
  end

  defp identity do
    case {Aiur.Gateway.Identity.current(), Aiur.Identity.instance_key()} do
      {%{gateway_id: id}, {:ok, key}} -> {id, key}
      _ -> nil
    end
  end
end
