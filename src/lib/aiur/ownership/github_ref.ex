defmodule Aiur.Ownership.GitHubRef do
  @moduledoc """
  Reads, claims, transfers and releases the ticket ownership record at
  `refs/aiur/owners/<ticket>` with compare-and-set only (MPG-101 / KTD-2).

  Every write is a GraphQL `updateRefs` carrying `beforeOid`. A losing write has
  no recognisable error text, so a loss is never inferred from a response: after
  any failed write the ref is re-read once, and only that read decides
  (`:won` if it holds our commit, `:lost` if another record, else `:unknown`).

  GitHub's GraphQL `ref` and `refs(refPrefix:)` fields do not resolve refs outside
  the standard namespaces: they answer null and empty for `refs/aiur/owners/*`
  (#8799). A read therefore resolves the ref name with `object(expression:)`, and
  a listing uses REST `git/matching-refs` and then reads the commits by oid.

  A single-ref read that keeps hitting a server error falls back to `Aiur.Ownership.RestRead`.

  Reads match no `ReadCache` shape, so they are never cached. Callers are declared
  as `:ownership_ref_read` and `:ownership_ref_write`.
  """

  alias Aiur.GitHub.Access
  alias Aiur.Ownership.{Lease, Record, RestRead}

  @zero_oid String.duplicate("0", 40)
  @prefix "refs/aiur/owners/"

  # Head oid and record come from one resolved commit, so they can never disagree.
  @record_fields ~s|... on Commit { oid file(path:"owner.json"){ object { ... on Blob { text } } } }|

  @read_query """
  query($owner:String!,$name:String!,$qualified:String!){
    repository(owner:$owner,name:$name){
      id
      head: object(expression:$qualified){ #{@record_fields} }
    }
  }
  """

  @batch 100

  @update_query """
  mutation($input:UpdateRefsInput!){ updateRefs(input:$input){ clientMutationId } }
  """

  @type observed :: %{oid: String.t() | nil, record: Record.t() | nil, repository_id: String.t()}
  @type outcome :: {:won, Record.t()} | {:lost, Record.t()} | {:unknown, term()}

  @doc "Reads the ref head and its record. `oid: nil` means no ref."
  @spec read(String.t(), String.t(), keyword()) :: {:ok, observed()} | {:unknown, term()}
  def read(repo, ticket, opts \\ []) do
    with {:ok, owner, name} <- split_repo(repo),
         :ok <- validate_ticket(ticket),
         {:ok, token} <- Access.require_token(opts),
         vars = %{"owner" => owner, "name" => name, "qualified" => @prefix <> ticket},
         {:ok, body} <- read_either(vars, token, opts) do
      parse_read(body)
    else
      {:error, reason} -> {:unknown, reason}
    end
  end

  # A server error that outlasts the retries is answered through REST instead (#8822).
  defp read_either(%{"owner" => owner, "name" => name, "qualified" => ref} = vars, token, opts) do
    with {:error, reason} <- read_head(vars, token, opts, 1),
         true <- server_error?(reason) || {:error, reason},
         {:error, rest_reason} <- RestRead.read(rest_get(owner, name, token, opts), ref) do
      {:error, {:rest_fallback_failed, reason, rest_reason}}
    end
  end

  # The push fence reads inside its own process, so one GraphQL read plus the three REST requests
  # must stay inside its 60 s check timeout.
  defp rest_get(owner, name, token, opts) do
    request_fun = request_fun(opts)
    bounded = &request_fun.(Map.put(&1, :timeout_ms, 5_000))
    &Access.fetch_json_map(bounded, token, "#{Access.base_url()}/repos/#{owner}/#{name}" <> &1, caller: "ownership_ref_read")
  end

  defp server_error?({:graphql, "Something went wrong" <> _}), do: true
  defp server_error?({:http, status, _}), do: status >= 500
  defp server_error?({:github, :http, %{status: status}}), do: status >= 500
  defp server_error?(_reason), do: false

  # GitHub answers some reads with a transient server error (#8799). Rate and permission errors are not retried.
  defp read_head(vars, token, opts, attempt) do
    case graphql(@read_query, vars, :ownership_ref_read, token, opts) do
      {:error, {:graphql, "Something went wrong" <> _}} = error ->
        if attempt < Keyword.get(opts, :max_attempts, 3) do
          _ = backoff(attempt, opts)
          read_head(vars, token, opts, attempt + 1)
        else
          error
        end

      result ->
        result
    end
  end

  defp backoff(attempt, opts), do: Keyword.get(opts, :sleep_fun, &Process.sleep/1).(Enum.at([0, 250, 1000], attempt, 1000))

  @doc """
  Lists every ownership ref under `prefix` (e.g. `"refs/aiur/owners/"`), keyed by ticket.
  A failed listing or batch, or more than `opts[:max_pages]` (default 10) batches of 100, is
  `{:unknown, _}`: a partial list is never `:ok`. A malformed record marks only its own key.

  The ref listing is conditional. A 304 means every head oid is unchanged, so the held records
  are returned with no further read. Only a fully decoded list is held.
  """
  @spec list_owned(String.t(), String.t(), keyword()) ::
          {:ok, [{String.t(), {:ok, observed()} | {:unknown, term()}}]} | {:unknown, term()}
  def list_owned(repo, prefix \\ @prefix, opts \\ []) do
    with {:ok, owner, name} <- split_repo(repo),
         {:ok, token} <- Access.require_token(opts) do
      "refs/" <> path = prefix
      # `git/matching-refs` answers every match in one response.
      url = "#{Access.base_url()}/repos/#{owner}/#{name}/git/matching-refs/#{path}"
      key = {__MODULE__, :listing, repo, prefix}
      {etag, held} = :persistent_term.get(key, {nil, nil})

      case Access.fetch_json_list_conditional(request_fun(opts), token, url, etag, caller: "ownership_ref_read") do
        {:not_modified, _etag} -> {:ok, held}
        {:ok, refs, etag} -> refs |> read_listed(prefix, %{"owner" => owner, "name" => name}, token, opts) |> hold(key, etag)
        {:error, reason} -> {:unknown, reason}
      end
    else
      {:error, reason} -> {:unknown, reason}
    end
  end

  defp read_listed(refs, prefix, vars, token, opts) do
    cap = Keyword.get(opts, :max_pages, 10)

    with {:ok, parsed} <- parse_refs(refs, prefix),
         batches = Enum.chunk_every(parsed, @batch),
         :ok <- if(length(batches) > cap, do: {:error, {:too_many_pages, cap}}, else: :ok) do
      read_batches(batches, vars, token, opts)
    else
      {:error, reason} -> {:unknown, reason}
    end
  end

  defp hold({:ok, entries} = listed, key, etag) when is_binary(etag) do
    if Enum.all?(entries, &match?({_, {:ok, _}}, &1)), do: :persistent_term.put(key, {etag, entries})
    listed
  end

  defp hold(listed, _key, _etag), do: listed

  # The oid is interpolated into the batch query, so only a hex object id is accepted.
  defp parse_refs(refs, prefix) do
    parsed =
      Enum.map(refs, fn
        %{"ref" => ref, "object" => %{"sha" => oid}} when is_binary(ref) and is_binary(oid) ->
          if oid =~ ~r/\A[0-9a-f]+\z/, do: {String.replace_prefix(ref, prefix, ""), oid}

        _ ->
          nil
      end)

    if Enum.all?(parsed), do: {:ok, parsed}, else: {:error, :invalid_response}
  end

  defp read_batches(batches, vars, token, opts) do
    batches
    |> Enum.with_index(1)
    |> Enum.reduce_while({:ok, []}, fn {batch, n}, {:ok, acc} ->
      case read_batch(batch, vars, token, opts) do
        {:ok, entries} -> {:cont, {:ok, acc ++ entries}}
        {:error, reason} -> {:halt, {:unknown, {:page, n, reason}}}
      end
    end)
  end

  defp read_batch(batch, vars, token, opts) do
    fields = Enum.map_join(Enum.with_index(batch), "\n", fn {{_ticket, oid}, i} -> ~s|o#{i}: object(oid:"#{oid}"){ #{@record_fields} }| end)
    query = "query($owner:String!,$name:String!){ repository(owner:$owner,name:$name){\n#{fields}\n} }"

    case graphql(query, vars, :ownership_ref_read, token, opts) do
      {:ok, %{"data" => %{"repository" => %{} = repository}}} ->
        {:ok, Enum.map(Enum.with_index(batch), fn {{ticket, _oid}, i} -> {ticket, decode_commit(repository["o#{i}"], nil)} end)}

      {:ok, _body} ->
        {:error, :invalid_response}

      {:error, _} = error ->
        error
    end
  end

  @doc """
  Claims `ticket` for `claimant` (`gateway_id`, `gateway_label`, `daemon_key`,
  `actor`, `reason`). Absent or released tickets are written at `epoch + 1`; a
  ticket already owned by the same `gateway_id` and `daemon_key` is `:won` with
  no write. One owned by anyone else is `:lost` with no write unless its lease
  expired, which `reclaim/5` takes over.
  """
  @spec claim(String.t(), String.t(), map(), keyword()) :: outcome()
  def claim(repo, ticket, claimant, opts \\ []) do
    case read(repo, ticket, opts) do
      {:ok, %{record: record} = observed} when is_nil(record) or record.state == "released" ->
        place(repo, ticket, observed, claimant, opts)

      {:ok, %{record: %{gateway_id: id, daemon_key: key} = record}}
      when id == claimant.gateway_id and key == claimant.daemon_key ->
        {:won, record}

      {:ok, observed} ->
        reclaim(repo, ticket, observed, claimant, opts)

      {:unknown, _} = unknown ->
        unknown
    end
  end

  @doc "Assigns an observed absent or released ticket using the same compare-and-set as transfers."
  @spec place(String.t(), String.t(), observed(), map(), keyword()) :: outcome()
  def place(repo, ticket, observed, target, opts \\ [])

  def place(repo, ticket, %{record: nil} = observed, target, opts),
    do: write(repo, ticket, observed, build(repo, ticket, target, "owned", 0, opts), opts)

  def place(repo, ticket, %{record: %Record{state: "released", epoch: epoch}} = observed, target, opts),
    do: write(repo, ticket, observed, build(repo, ticket, target, "owned", epoch, opts), opts)

  def place(_repo, _ticket, %{record: %Record{} = record}, _target, _opts), do: {:lost, record}

  @doc """
  Takes over a ticket whose lease expired (as `observed` by the caller) for `claimant`, at
  `epoch + 1` with reason `reclaim`. A live or pre-lease owner is `:lost` with no write; two
  machines reclaiming at once race on the compare-and-set and exactly one wins.
  """
  @spec reclaim(String.t(), String.t(), observed(), map(), keyword()) :: outcome()
  def reclaim(repo, ticket, %{record: record} = observed, claimant, opts \\ []) do
    if Lease.expired?(record, now(opts)) do
      advance(repo, ticket, observed, opts, fn epoch ->
        build(repo, ticket, Map.put(claimant, :reason, "reclaim"), "owned", epoch, opts)
      end)
    else
      {:lost, record}
    end
  end

  @doc """
  Extends the lease of an owned ticket (as `observed` by the caller). The epoch is unchanged, so
  the fence keeps the running agent; a stale `observed` is `:lost`.
  """
  @spec heartbeat(String.t(), String.t(), observed(), keyword()) :: outcome()
  def heartbeat(repo, ticket, %{record: %Record{state: "owned"} = record} = observed, opts \\ []) do
    write(repo, ticket, observed, {:ok, Map.merge(record, Lease.grant(now(opts)))}, opts)
  end

  @doc "Hands an owned ticket (as `observed` by the caller) to `new_owner`. A stale `observed` is `:lost`."
  @spec transfer(String.t(), String.t(), observed(), map(), keyword()) :: outcome()
  def transfer(repo, ticket, observed, new_owner, opts \\ []) do
    advance(repo, ticket, observed, opts, fn epoch ->
      build(repo, ticket, Map.put(new_owner, :reason, "transfer"), "owned", epoch, opts)
    end)
  end

  @doc "Releases an owned ticket (as `observed` by the caller), keeping the owner fields."
  @spec release(String.t(), String.t(), observed(), keyword()) :: outcome()
  def release(repo, ticket, observed, opts \\ []) do
    advance(repo, ticket, observed, opts, fn epoch ->
      owner = observed.record |> Map.take([:gateway_id, :gateway_label, :daemon_key, :actor]) |> Map.put(:reason, "release")
      build(repo, ticket, owner, "released", epoch, opts)
    end)
  end

  defp advance(repo, ticket, %{record: %Record{state: "owned", epoch: epoch}} = observed, opts, build_fun) do
    write(repo, ticket, observed, build_fun.(epoch), opts)
  end

  defp advance(_repo, _ticket, %{record: %Record{} = record}, _opts, _build_fun), do: {:lost, record}

  defp build(repo, ticket, owner, state, previous_epoch, opts) do
    now = now(opts)
    at = now |> DateTime.truncate(:second) |> DateTime.to_iso8601()
    lease = if state == "owned", do: Lease.grant(now), else: %{}

    lease
    |> Map.merge(%{
      repo: repo,
      ticket: ticket,
      state: state,
      gateway_id: owner.gateway_id,
      gateway_label: owner.gateway_label,
      daemon_key: owner.daemon_key,
      epoch: previous_epoch + 1,
      previous_epoch: previous_epoch,
      actor: owner.actor,
      reason: owner.reason,
      note: Map.get(owner, :note),
      at: at
    })
    |> Record.new()
  end

  defp now(opts), do: Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)

  defp write(_repo, _ticket, _observed, {:error, reason}, _opts), do: {:unknown, reason}

  defp write(repo, ticket, observed, {:ok, record}, opts) do
    before = observed.oid

    with {:ok, owner, name} <- split_repo(repo),
         {:ok, token} <- Access.require_token(opts),
         {:ok, blob} <- rest(token, owner, name, "blobs", %{"content" => Record.encode(record), "encoding" => "utf-8"}, opts),
         tree_entry = %{"path" => "owner.json", "mode" => "100644", "type" => "blob", "sha" => blob},
         {:ok, tree} <- rest(token, owner, name, "trees", %{"tree" => [tree_entry]}, opts),
         message = "aiur ownership #{ticket} epoch #{record.epoch}",
         commit = %{"message" => message, "tree" => tree, "parents" => List.wrap(before)},
         {:ok, new} <- rest(token, owner, name, "commits", commit, opts) do
      update = %{"name" => @prefix <> ticket, "beforeOid" => before || @zero_oid, "afterOid" => new}
      vars = %{"input" => %{"repositoryId" => observed.repository_id, "refUpdates" => [update]}}

      ctx = %{repo: repo, ticket: ticket, before: before, new: new, record: record, vars: vars, token: token, opts: opts}
      send_update(ctx, 1)
    else
      # Nothing reached the ref: the blob/tree/commit objects are unreachable garbage.
      {:error, reason} -> {:unknown, reason}
    end
  end

  defp send_update(ctx, attempt) do
    case graphql(@update_query, ctx.vars, :ownership_ref_write, ctx.token, ctx.opts) do
      {:ok, _body} -> {:won, ctx.record}
      {:error, reason} -> classify_by_reread(ctx, reason, attempt)
    end
  end

  # No response text is trusted: a held request was never sent, anything else is
  # settled by one uncached read of the ref.
  defp classify_by_reread(_ctx, {:github, :local_hold, _} = reason, _attempt), do: {:unknown, reason}

  defp classify_by_reread(%{repo: repo, ticket: ticket, before: before, new: new, record: record, opts: opts} = ctx, reason, attempt) do
    case read(repo, ticket, opts) do
      {:ok, %{oid: ^new}} -> {:won, record}
      {:ok, %{oid: ^before}} -> retry_or_unknown(ctx, reason, attempt)
      {:ok, %{record: %Record{} = current}} -> {:lost, current}
      {:unknown, error} -> {:unknown, {:reread, error}}
    end
  end

  # Only a GraphQL `errors` result or a 422 can be a transient refusal of an update
  # that did not apply; transport, 5xx, auth and rate errors are never retried.
  defp retry_or_unknown(ctx, reason, attempt) do
    if retriable?(reason) and attempt < Keyword.get(ctx.opts, :max_attempts, 3) do
      _ = backoff(attempt, ctx.opts)
      send_update(ctx, attempt + 1)
    else
      {:unknown, reason}
    end
  end

  defp retriable?({:graphql, _}), do: true
  defp retriable?({:http, 422, _}), do: true
  defp retriable?(_reason), do: false

  defp parse_read(%{"data" => %{"repository" => %{"id" => id, "head" => head}}}) when is_binary(id) do
    if is_nil(head),
      do: {:ok, %{oid: nil, record: nil, repository_id: id}},
      else: decode_commit(head, id)
  end

  defp parse_read(_body), do: {:unknown, :invalid_response}

  defp decode_commit(%{"oid" => oid, "file" => %{"object" => %{"text" => text}}}, id) when is_binary(oid) and is_binary(text),
    do: decode_head(oid, text, id)

  defp decode_commit(_commit, _id), do: {:unknown, {:undecodable, :missing_blob}}

  # A corrupt record is never "absent": that would let a second gateway claim over it.
  defp decode_head(oid, text, id) do
    case Record.decode(text) do
      {:ok, record} -> {:ok, %{oid: oid, record: record, repository_id: id}}
      {:error, reason} -> {:unknown, {:undecodable, reason}}
    end
  end

  defp graphql(query, vars, caller, token, opts) do
    case Access.github_graphql_response(request_fun(opts), token, query, vars, caller: caller) do
      {:ok, body, _response} -> {:ok, body}
      {:error, reason, response} -> {:error, graphql_reason(reason, response)}
    end
  end

  defp graphql_reason({:github, :timeout, _}, _response), do: :timeout
  defp graphql_reason(_reason, %{status: 200, body: %{"errors" => [%{"message" => message} | _]}}), do: {:graphql, message}
  defp graphql_reason(_reason, %{status: status, body: %{"message" => message}}) when is_integer(status), do: {:http, status, message}
  defp graphql_reason(reason, _response), do: reason

  defp rest(token, owner, name, path, body, opts) do
    request = %{
      method: :post,
      url: "#{Access.base_url()}/repos/#{owner}/#{name}/git/#{path}",
      token: token,
      caller: "ownership_ref_write",
      body: body
    }

    case request_fun(opts).(request) do
      {:ok, %{status: 201, body: %{"sha" => sha}}} when is_binary(sha) -> {:ok, sha}
      {:ok, %{status: _} = response} -> {:error, Access.github_status_error(response)}
      {:error, _} = error -> error
    end
  end

  defp request_fun(opts), do: Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

  defp split_repo(repo) do
    case String.split(to_string(repo), "/") do
      [owner, name] when owner != "" and name != "" -> {:ok, owner, name}
      _ -> {:error, {:invalid_repo, repo}}
    end
  end

  # The ticket ends up in a ref name, so it is a trust boundary.
  defp validate_ticket(ticket) do
    if is_binary(ticket) and Regex.match?(~r/\A(pr-)?[1-9][0-9]{0,9}\z/, ticket),
      do: :ok,
      else: {:error, {:invalid_ticket, ticket}}
  end
end
