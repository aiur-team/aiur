defmodule Aiur.Ownership.ExternalClaimsCLI do
  @moduledoc "CLI adapter for externally operated ticket claims."

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Orchestrator.OperatorMessages.ExternalRework
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.Ownership
  alias Aiur.Ownership.{ExternalClaims, GitHubRef, Lease, Record}

  @spec run(keyword()) :: 0 | 64 | 75
  def run(opts) do
    with :ok <- ownership_enabled(opts),
         {:ok, repo} <- repository(opts),
         :ok <- valid_host(opts) do
      execute(repo, opts)
    else
      {:error, reason} -> fail(opts, reason, 64)
    end
  end

  defp execute(repo, opts) do
    case opts[:verb] do
      :list -> list(repo, opts)
      :ack -> acknowledge(repo, opts)
      verb when verb in [:claim, :heartbeat, :release] -> mutate(repo, verb, opts)
      _ -> fail(opts, "unknown claim operation", 64)
    end
  end

  defp mutate(repo, verb, opts) do
    with {:ok, ticket} <- ticket(opts),
         :ok <- epoch(verb, opts) do
      result =
        case verb do
          :claim -> ExternalClaims.claim(repo, ticket, opts[:host], github_opts(opts))
          :heartbeat -> ExternalClaims.heartbeat(repo, ticket, opts[:host], opts[:epoch], github_opts(opts))
          :release -> ExternalClaims.release(repo, ticket, opts[:host], opts[:epoch], github_opts(opts))
        end

      report(result, verb, opts)
    else
      {:error, reason} -> fail(opts, reason, 64)
    end
  end

  defp list(repo, opts) do
    github = github_opts(opts)

    case GitHubRef.list_owned(repo, "refs/aiur/owners/", github) do
      {:ok, entries} ->
        show_entries(ExternalClaims.expire(repo, entries, github), opts)

      {:unknown, reason} ->
        fail(opts, "claim list unavailable: #{inspect(reason)}", 75)
    end
  end

  defp show_entries(entries, opts) do
    if Enum.any?(entries, &match?({_, {:unknown, _}}, &1)) do
      fail(opts, "claim list is incomplete: an ownership record could not be read", 75)
    else
      records = for {_ticket, {:ok, %{record: %Record{state: "owned"} = record}}} <- entries, match_host?(record, opts[:host]), not Lease.expired?(record, now(opts)), do: record
      queue = Keyword.get(opts, :queue_fun, &queued_rework/1)

      case queue.(Enum.map(records, &{&1.ticket, &1.epoch})) do
        {:ok, pending} ->
          rows = Enum.map(records, &Map.put(describe(&1, opts), :rework, Map.get(pending, &1.ticket, [])))
          output(opts, rows, Enum.map_join(rows, "\n", &line/1))

        {:error, reason} ->
          fail(opts, "rework queue unavailable: #{inspect(reason)}", 75)
      end
    end
  end

  defp acknowledge(repo, opts) do
    with {:ok, ticket} <- ticket(opts),
         :ok <- epoch(:ack, opts),
         id when is_integer(id) and id > 0 <- opts[:message_id],
         {:ok, %{record: %Record{state: "owned"} = record}} <- GitHubRef.read(repo, ticket, github_opts(opts)),
         :ok <- ExternalClaims.matching_record(record, repo, ticket),
         true <-
           ExternalClaims.external?(record) and record.actor.id == "external:" <> opts[:host] and record.gateway_label == opts[:host] and record.daemon_key == opts[:host] and
             record.epoch == opts[:epoch] and not Lease.expired?(record, now(opts)),
         {:ok, pending} <- Keyword.get(opts, :queue_fun, &queued_rework/1).([{ticket, 0}]),
         %{id: ^id} = item <- Enum.find(Map.get(pending, ticket, []), &(&1.id == id)),
         :ok <- acknowledge_item(item, ticket, record.epoch, opts) do
      output(opts, %{ticket: "#{repo}##{ticket}", message_id: id, status: "acknowledged"}, "acknowledged rework #{id} for #{repo}##{ticket}")
    else
      {:error, reason} -> fail(opts, "could not acknowledge rework: #{inspect(reason)}", 75)
      {:unknown, reason} -> fail(opts, "ownership unknown: #{inspect(reason)}", 75)
      _ -> fail(opts, "claim, host, epoch or message id does not match", 64)
    end
  end

  defp acknowledge_item(%{ack_epoch: epoch}, _ticket, epoch, _opts), do: :ok

  defp acknowledge_item(item, ticket, epoch, opts) do
    with :ok <- Keyword.get(opts, :state_fun, &TicketTransition.write_state/3).(ticket, "rework", writer: :executor_rework),
         do: Keyword.get(opts, :ack_fun, &ack_rework/3).(ticket, item.id, epoch)
  end

  defp report({:won, record}, verb, opts) do
    details = describe(record, opts)
    output(opts, details, "#{verb}: " <> line(details))
  end

  defp report({:lost, record}, _verb, opts) do
    details = describe(record, opts)
    fail(opts, "claim refused: " <> line(details), 64)
  end

  defp report({:unknown, reason}, _verb, opts), do: fail(opts, "claim outcome unknown: #{inspect(reason)}", 75)

  defp describe(record, opts) do
    now = now(opts)

    %{
      ticket: "#{record.repo}##{record.ticket}",
      host: record.gateway_label,
      epoch: record.epoch,
      state: record.state,
      heartbeat_at: record.heartbeat_at,
      heartbeat_age_seconds: ExternalClaims.age_seconds(record, now),
      lease_expires_at: record.lease_expires_at,
      lease: Lease.status(record, now)
    }
  end

  defp line(record) do
    age = if is_integer(record.heartbeat_age_seconds), do: "#{record.heartbeat_age_seconds}s", else: "unknown"
    base = "#{record.ticket} host=#{record.host} epoch=#{record.epoch} state=#{record.state} heartbeat_age=#{age} lease=#{record.lease}"
    Enum.reduce(Map.get(record, :rework, []), base, fn item, acc -> acc <> "\n  rework #{item.id}: #{item.text}" end)
  end

  defp ownership_enabled(opts) do
    if Keyword.get_lazy(opts, :ownership_enabled, &Ownership.enabled?/0),
      do: :ok,
      else: {:error, "claims require instance.ownership: github on every participating daemon"}
  end

  defp repository(opts) do
    repo = Keyword.get_lazy(opts, :configured_repo, &GitHubConfig.repo/0)
    requested = opts[:repo] || repo

    if is_binary(repo) and is_binary(requested) and String.downcase(repo) == String.downcase(requested),
      do: {:ok, repo},
      else: {:error, "ticket repository does not match the selected project"}
  end

  defp valid_host(opts) do
    host = opts[:host]

    if (is_nil(host) and opts[:verb] == :list) or (is_binary(host) and Regex.match?(~r/\A[A-Za-z0-9_-]{1,64}\z/, host)),
      do: :ok,
      else: {:error, "--host must be 1..64 letters, digits, underscores or hyphens"}
  end

  defp ticket(opts) do
    if is_binary(opts[:ticket]) and Regex.match?(~r/\A[1-9][0-9]{0,9}\z/, opts[:ticket]),
      do: {:ok, opts[:ticket]},
      else: {:error, "ticket must be a positive issue number"}
  end

  defp epoch(:claim, _opts), do: :ok

  defp epoch(_verb, opts) do
    if is_integer(opts[:epoch]) and opts[:epoch] > 0,
      do: :ok,
      else: {:error, "--epoch must be the positive epoch returned by claim"}
  end

  defp match_host?(_record, nil), do: true
  defp match_host?(record, host), do: record.gateway_label == host

  defp github_opts(opts), do: Keyword.take(opts, [:request_fun, :token, :now, :sleep_fun, :external_claim_alert_fun])
  defp now(opts), do: Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
  defp queued_rework(tickets), do: ExternalRework.pending(Aiur.Project.whereis(Aiur.Orchestrator), tickets)
  defp ack_rework(ticket, id, epoch), do: ExternalRework.acknowledge(Aiur.Project.whereis(Aiur.Orchestrator), ticket, id, epoch)

  defp output(opts, data, text) do
    IO.puts(if opts[:json], do: Jason.encode!(data), else: text)
    0
  end

  defp fail(opts, message, code) do
    Keyword.get(opts, :error_fun, &IO.puts(:stderr, &1)).("aiur: #{message}")
    code
  end
end
