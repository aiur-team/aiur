defmodule Aiur.Ownership.MigrateCLI do
  @moduledoc """
  `aiur ownership migrate --map <prefix>=<gateway> ... [--apply] [--json]`.

  Without `--apply` nothing is written. A peer target requires a current registry pin and a fresh
  gateway status observation of the daemon that runs this repository.
  Exit codes: 0, 64 refusal, 75 a read failed or a claim outcome is unknown.
  """

  alias Aiur.Gateway.Identity, as: GatewayIdentity
  alias Aiur.Gateway.Registry
  alias Aiur.GitHub.{Config, Issues}
  alias Aiur.Ownership.{Delegation, GitHubRef, Migration, PeerState}

  @spec run(keyword()) :: 0 | 64 | 75
  def run(opts) do
    with {:ok, map} <- parse_maps(opts[:maps]),
         {:ok, targets} <- resolve(map, opts),
         {:ok, tickets} <- list(opts),
         {:ok, owners} <- owners(opts) do
      actions = tickets |> Enum.map(&Map.put(&1, :owner, Map.get(owners, &1.ticket))) |> Migration.plan(targets)
      warn_unmatched_prefixes(tickets, Map.keys(map), opts)
      report(actions, opts)
    else
      {:error, message} -> fail(opts, message, 64)
      {:unknown, message} -> fail(opts, message, 75)
    end
  end

  defp report(actions, opts) do
    plan = summary(actions)

    if opts[:apply] == true do
      claim = Keyword.get(opts, :claim_fun) || default_claim(opts)
      result = Migration.apply(actions, claim_fun: claim)
      print(opts, result, Map.put(plan, :applied, true), if(result.unknown > 0, do: 75, else: 0))
    else
      print(opts, nil, Map.put(plan, :applied, false), 0)
    end
  end

  defp summary(actions) do
    counts = Enum.frequencies_by(actions, &elem(&1, 0))

    %{
      claim: counts[:claim] || 0,
      already: counts[:already] || 0,
      conflict: counts[:conflict] || 0,
      ambiguous: counts[:ambiguous] || 0,
      unknown: counts[:unknown] || 0,
      skip: counts[:skip] || 0,
      issues: for({kind, ticket, detail} <- actions, kind in [:conflict, :ambiguous, :unknown], do: %{kind: kind, ticket: ticket, detail: detail}),
      writes: 0
    }
  end

  defp print(opts, result, plan, code) do
    out = if result, do: Map.merge(plan, %{writes: result.writes, result: result}), else: plan

    text =
      "plan: #{plan.claim} claim, #{plan.already} already, #{plan.conflict} conflict, #{plan.ambiguous} ambiguous, #{plan.unknown} unknown, #{plan.skip} skip\nwrites: #{out.writes}" <>
        if(result, do: ", lost: #{result.lost}, unknown: #{result.unknown}", else: "")

    IO.puts(if opts[:json], do: Jason.encode!(Aiur.JSONSafe.normalize(out)), else: text)
    code
  end

  defp parse_maps(maps) when is_list(maps) and maps != [] do
    Enum.reduce_while(maps, {:ok, %{}}, fn entry, {:ok, acc} ->
      case String.split(to_string(entry), "=", parts: 2) do
        [prefix, gateway] when prefix != "" and gateway != "" -> {:cont, {:ok, Map.put(acc, prefix, gateway)}}
        _ -> {:halt, {:error, "--map expects <prefix>=<gateway>, got #{inspect(entry)}"}}
      end
    end)
  end

  defp parse_maps(_), do: {:error, "at least one --map <prefix>=<gateway> is required"}

  defp resolve(map, opts) do
    identity = Keyword.get_lazy(opts, :identity_fun, fn -> &identity/0 end).()

    if valid_target?(identity),
      do: resolve_mappings(map, identity, opts),
      else: {:error, "gateway identity or daemon key unavailable; cannot migrate"}
  end

  defp resolve_mappings(map, identity, opts) do
    Enum.reduce_while(map, {:ok, %{}}, fn {prefix, gateway}, {:ok, acc} ->
      case resolve_target(gateway, identity, opts) do
        {:ok, target} -> {:cont, {:ok, Map.put(acc, prefix, target)}}
        error -> {:halt, error}
      end
    end)
  end

  defp resolve_target(gateway, identity, opts) do
    if String.downcase(gateway) in Enum.map([identity.gateway_id, identity.gateway_label], &String.downcase/1),
      do: {:ok, identity},
      else: peer_target(gateway, opts)
  end

  defp peer_target(gateway, opts) do
    registry = Keyword.get(opts, :registry_fun, &Registry.get/0)
    read_peer = Keyword.get(opts, :peer_fun, &PeerState.peer/1)

    with {:ok, %{peers: peers, last_error: nil}} <- registry.(),
         [pinned] <- Enum.filter(Map.values(peers), &named_peer?(&1, gateway)),
         id when is_binary(id) <- pinned.gateway_id,
         %{gateway_id: ^id, label: label, daemon_key: key} = peer <- read_peer.(id),
         target = %{gateway_id: id, gateway_label: label, daemon_key: key},
         true <- valid_target?(target) and current_project?(peer, repo(opts), opts) do
      {:ok, target}
    else
      _ -> {:error, "unknown gateway #{inspect(gateway)} for this repository; check its registry pin and refresh aiur gateway status"}
    end
  end

  defp named_peer?(peer, name) do
    Enum.any?([peer.name, peer.label, peer.gateway_id], &(is_binary(&1) and String.downcase(&1) == String.downcase(name)))
  end

  defp valid_target?(target), do: Enum.all?([target[:gateway_id], target[:gateway_label], target[:daemon_key]], &(is_binary(&1) and &1 != ""))

  defp current_project?(%{observed_at: %DateTime{} = at, projects: projects}, repo, opts) when is_list(projects) and is_binary(repo) do
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
    DateTime.diff(now, at, :millisecond) in 0..Delegation.fresh_ms() and Enum.any?(projects, &match_repo?(&1, repo))
  end

  defp current_project?(_peer, _repo, _opts), do: false
  defp match_repo?(project, repo), do: is_binary(project) and String.downcase(project) == String.downcase(repo)

  defp identity do
    key = with {:ok, key} <- Aiur.Identity.instance_key(), do: key
    Map.put(GatewayIdentity.current(), :daemon_key, if(is_binary(key), do: key))
  end

  defp list(opts) do
    case Keyword.get(opts, :list_fun) || (&list_open/0) do
      fun when is_function(fun, 0) -> fun.() |> wrap("open-issue listing failed")
    end
  end

  defp list_open do
    with {:ok, issues} <- Issues.list_open_issues(), do: {:ok, Enum.map(issues, &%{ticket: &1.identifier, labels: &1.labels || []})}
  end

  defp owners(opts) do
    fun = Keyword.get(opts, :owners_fun) || fn -> GitHubRef.list_owned(repo(opts)) end

    case fun.() do
      {:ok, entries} -> {:ok, Enum.reduce(entries, %{}, &owner_entry/2)}
      other -> wrap(other, "ownership listing failed")
    end
  end

  defp owner_entry({ticket, {:ok, %{record: record}}}, acc) when not is_nil(record), do: Map.put(acc, ticket, record)
  defp owner_entry({ticket, {:unknown, reason}}, acc), do: Map.put(acc, ticket, {:unknown, reason})
  defp owner_entry(_, acc), do: acc

  defp wrap({:ok, _} = ok, _), do: ok
  defp wrap({:error, reason}, what), do: {:unknown, "#{what} (#{inspect(reason)}); nothing written"}
  defp wrap({:unknown, reason}, what), do: {:unknown, "#{what} (#{inspect(reason)}); nothing written"}

  defp default_claim(opts) do
    repo = repo(opts)
    actor = %{kind: "human", id: "cli:#{System.get_env("USER", "unknown")}"}
    claim = Keyword.get(opts, :ref_claim_fun, &GitHubRef.claim/3)
    fn ticket, target -> claim.(repo, ticket, Map.merge(target, %{actor: actor, reason: "migration"})) end
  end

  defp repo(opts), do: Keyword.get_lazy(opts, :repo, &Config.repo/0)

  defp warn_unmatched_prefixes(tickets, prefixes, opts) do
    for prefix <- Migration.unmatched_prefixes(tickets, prefixes) do
      diagnostic(opts, "warning: --map prefix #{inspect(prefix)} matched no open ticket state labels")
    end
  end

  defp fail(opts, message, code) do
    diagnostic(opts, message)
    code
  end

  defp diagnostic(opts, message), do: Keyword.get(opts, :error_fun, &IO.puts(:stderr, &1)).("aiur: #{message}")
end
