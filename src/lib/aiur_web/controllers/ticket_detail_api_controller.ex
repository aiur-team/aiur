defmodule AiurWeb.TicketDetailApiController do
  @moduledoc "JSON read surface for durable ticket detail."
  use Phoenix.Controller, formats: [:json]

  alias Aiur.{AgentLog, BuildOrder, Commands, GitHub.Issues.RawIssue, RecentMergeStore, TrackerIdentity, Workspace}
  alias AiurWeb.CommandMediaResponse

  @spec show(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def show(conn, %{"identifier" => identifier} = params) do
    with :ok <- authorize(conn.assigns[:ticket_detail_grant], identifier),
         {:ok, payload, _identity} <- read_detail(identifier, timeline_limit(params), params["cursor"]) do
      json(conn, payload)
    else
      {:error, :invalid_identifier} -> failure(conn, 422, "invalid_identifier", "identifier must be a positive ticket number")
      {:error, :not_found} -> failure(conn, 404, "ticket_not_found", "Ticket was not found")
      _unavailable -> failure(conn, 503, "ticket_detail_unavailable", "Ticket detail is unavailable")
    end
  end

  def show(conn, _params), do: failure(conn, 422, "invalid_identifier", "identifier must be a positive ticket number")

  @spec mint_grant(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def mint_grant(conn, %{"subject" => subject, "scope" => scope} = params) do
    with {:ok, secret} <- AiurWeb.CommandsScopeAuth.signing_secret(conn),
         {:ok, minted} <- Aiur.TicketDetailGrant.mint(subject, scope, secret: secret, ttl_s: Map.get(params, "ttl_s", 900)) do
      conn |> put_status(201) |> json(%{"token" => minted.token, "expires_at" => DateTime.to_iso8601(minted.expires_at)})
    else
      _invalid -> failure(conn, 422, "invalid_scope", "Ticket detail grant request is invalid")
    end
  end

  def mint_grant(conn, _params), do: failure(conn, 422, "invalid_scope", "Ticket detail grant request is invalid")

  @spec media(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def media(conn, %{"identifier" => identifier, "media_id" => media_id, "exp" => exp, "sig" => signature}) do
    with {:ok, secret} <- AiurWeb.CommandsScopeAuth.signing_secret(),
         {:ok, item} <- Aiur.TicketDetailMedia.resolve(identifier, media_id, exp, signature, secret: secret) do
      CommandMediaResponse.respond(conn, {:ok, item})
    else
      _invalid -> failure(conn, 403, "media_signature_invalid", "Media URL is invalid or expired")
    end
  end

  def media(conn, _params), do: failure(conn, 403, "media_signature_invalid", "Media URL is invalid or expired")

  @spec stream(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def stream(conn, %{"identifier" => identifier}) do
    with :ok <- authorize(conn.assigns[:ticket_detail_grant], identifier),
         {:ok, payload, identity} <- read_detail(identifier, 100, nil),
         :ok <- BuildOrder.TicketHistoryProvider.subscribe(identity),
         :ok <- BuildOrder.TicketDetailCoordinator.subscribe(identity) do
      conn |> stream_headers() |> Plug.Conn.send_chunked(200) |> stream_changes(identifier, identity, payload["version"])
    else
      {:error, :invalid_identifier} -> failure(conn, 422, "invalid_identifier", "identifier must be a positive ticket number")
      {:error, :not_found} -> failure(conn, 404, "ticket_not_found", "Ticket was not found")
      _unavailable -> failure(conn, 503, "ticket_detail_unavailable", "Ticket detail is unavailable")
    end
  end

  def stream(conn, _params), do: failure(conn, 422, "invalid_identifier", "identifier must be a positive ticket number")

  @spec method_not_allowed(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def method_not_allowed(conn, _params) do
    conn |> Plug.Conn.put_resp_header("allow", "GET") |> failure(422, "method_not_allowed", "method not allowed")
  end

  defp payload(snapshot, history, raw, limit, secret, cursor) do
    merges = ticket_merges(snapshot.identity)
    commands = ticket_commands(snapshot.identity.identifier)
    all_entries = timeline(history.entries, merges, commands)
    page = timeline_page(all_entries, limit, cursor)

    %{
      "identifier" => snapshot.identity.identifier,
      "title" => snapshot.title,
      "url" => snapshot.url,
      "state" => if(raw["state"] == "closed", do: "closed", else: "open"),
      "labels" => labels(raw),
      "status" => status(raw),
      "phase" => phase(history.entries),
      "summary" => %{
        "text" => summary(snapshot, history.status_label, commands, merges),
        "source" => summary_sources(snapshot, history.status_label, commands, merges),
        "as_of" => iso(history.observed_at)
      },
      "pr" => primary_pr(snapshot, merges),
      "rounds" => rounds(snapshot, merges),
      "media" => Aiur.TicketDetailMedia.list(snapshot.identity.identifier, secret) ++ Aiur.TicketDetailMedia.merge_media(snapshot.identity.identifier, merges, secret),
      "timeline" => page.entries,
      "live" => live(snapshot.identity.identifier),
      "commands" => commands,
      "freshness" => %{"as_of" => iso(history.observed_at), "stale" => stale_sources(history)},
      "next_cursor" => page.next_cursor
    }
  end

  defp healthy_detail(%{health: health, detail: %BuildOrder.TicketDetail.Snapshot{} = snapshot}) when health in [:healthy, :stale], do: {:ok, snapshot}
  defp healthy_detail(%{failure: %{kind: :not_found}}), do: {:error, :not_found}
  defp healthy_detail(_state), do: {:error, :unavailable}

  defp read_detail(identifier, limit, cursor) do
    with {:ok, number} <- ticket_number(identifier),
         {:ok, repository} <- BuildOrder.TicketDetail.configured_repository([]),
         {:ok, raw, _cost} <- raw_issue(number, repository),
         {:ok, identity} <- TrackerIdentity.from_github(raw, repository, repository),
         {:ok, detail_state} <- BuildOrder.TicketDetailCoordinator.request(identity),
         {:ok, history} <- BuildOrder.TicketHistoryProvider.request(identity),
         {:ok, snapshot} <- healthy_detail(detail_state),
         {:ok, secret} <- AiurWeb.CommandsScopeAuth.signing_secret() do
      payload = payload(snapshot, history, raw, limit, secret, cursor)
      {:ok, Map.put(payload, "version", version(payload)), identity}
    else
      {:error, {:github, :http, %{status: 404}}} -> {:error, :not_found}
      {:error, failure} -> not_found_failure(failure)
      error -> error
    end
  end

  defp not_found_failure(%BuildOrder.TicketDetail.Failure{kind: :not_found}), do: {:error, :not_found}
  defp not_found_failure(error), do: error

  defp raw_issue(number, repository), do: RawIssue.fetch_issue_raw_conditional(number, repository: repository)

  defp stream_headers(conn) do
    conn |> Plug.Conn.put_resp_content_type("text/event-stream") |> Plug.Conn.put_resp_header("cache-control", "no-cache") |> Plug.Conn.put_resp_header("x-accel-buffering", "no")
  end

  defp stream_changes(conn, identifier, identity, last_version) do
    receive do
      {:ticket_history_updated, _snapshot} -> write_version(conn, identifier, identity, last_version)
      {:ticket_detail_updated, _snapshot} -> write_version(conn, identifier, identity, last_version)
      {:ticket_history_reset, _epoch} -> write_version(conn, identifier, identity, last_version)
      {:ticket_detail_coordinator_reset, _epoch} -> write_version(conn, identifier, identity, last_version)
    after
      15_000 -> heartbeat(conn, identifier, identity, last_version)
    end
  end

  defp write_version(conn, identifier, identity, last_version) do
    case read_detail(identifier, 100, nil) do
      {:ok, %{"version" => ^last_version}, ^identity} -> stream_changes(conn, identifier, identity, last_version)
      {:ok, payload, ^identity} -> send_stream_event(conn, identifier, identity, payload["version"])
      _error -> stream_changes(conn, identifier, identity, last_version)
    end
  end

  defp heartbeat(conn, identifier, identity, last_version) do
    case Plug.Conn.chunk(conn, ": keepalive\n\n") do
      {:ok, conn} -> stream_changes(conn, identifier, identity, last_version)
      _closed -> conn
    end
  end

  defp send_stream_event(conn, identifier, identity, version) do
    data = Jason.encode!(%{"version" => version})

    case Plug.Conn.chunk(conn, "event: detail.changed\ndata: #{data}\n\n") do
      {:ok, conn} -> stream_changes(conn, identifier, identity, version)
      _closed -> conn
    end
  end

  defp authorize(nil, _identifier), do: :ok
  defp authorize(%{tickets: tickets}, identifier) when is_list(tickets), do: if(String.downcase(identifier) in tickets, do: :ok, else: {:error, :not_found})

  defp authorize(%{scope: %{"repo" => repo}}, _identifier) do
    case BuildOrder.TicketDetail.configured_repository([]) do
      {:ok, {owner, repository}} -> if String.downcase("#{owner}/#{repository}") == repo, do: :ok, else: {:error, :not_found}
      _ -> {:error, :not_found}
    end
  end

  defp authorize(%{scope: %{"tickets" => tickets}}, identifier) when is_list(tickets), do: if(String.downcase(identifier) in tickets, do: :ok, else: {:error, :not_found})

  defp authorize(_grant, _identifier), do: :ok

  defp ticket_number(identifier) when is_binary(identifier) do
    case Integer.parse(identifier) do
      {number, ""} when number > 0 -> {:ok, number}
      _invalid -> {:error, :invalid_identifier}
    end
  end

  defp ticket_number(_identifier), do: {:error, :invalid_identifier}
  defp timeline_limit(%{"timeline_limit" => value}) when is_integer(value) and value in 1..100, do: value

  defp timeline_limit(%{"timeline_limit" => value}) when is_binary(value) do
    case Integer.parse(value) do
      {limit, ""} when limit in 1..100 -> limit
      _invalid -> 100
    end
  end

  defp timeline_limit(_params), do: 100
  defp labels(%{"labels" => labels}) when is_list(labels), do: Enum.map(labels, &Map.get(&1, "name", ""))
  defp labels(_raw), do: []
  defp status(%{"state" => "closed"}), do: "done"
  defp status(%{"labels" => labels}) when is_list(labels), do: label_status(labels)
  defp status(_raw), do: "working"

  defp label_status(labels) do
    names = Enum.map(labels, &Map.get(&1, "name", ""))

    cond do
      "agent:rework" in names -> "rework"
      "agent:human-review" in names -> "human_review"
      "agent:ci-wait" in names -> "ci_wait"
      "agent:error" in names -> "error"
      "agent:todo" in names -> "queued"
      true -> "working"
    end
  end

  defp phase(entries) when is_list(entries) do
    entries
    |> Enum.reverse()
    |> Enum.find_value(fn
      %{kind: :phase, details: %{stage: stage}} when is_atom(stage) -> Atom.to_string(stage)
      %{kind: :phase, label: label} when is_binary(label) -> String.downcase(label)
      _other -> nil
    end)
  end

  defp phase(_entries), do: nil

  defp primary_pr(_snapshot, [merge | _]) do
    %{
      "number" => merge.number,
      "url" => merge.url,
      "state" => "merged",
      "draft" => false,
      "head_sha" => merge.head_sha,
      "merged_at" => iso(merge.merged_at),
      "merge_commit_sha" => merge.merge_commit_sha,
      "ci" => %{"state" => "unknown", "failing" => []}
    }
  end

  defp primary_pr(%{destinations: %{primary_pull_request: %{number: number, url: url, state: state, draft?: draft}}}, _merges),
    do: %{"number" => number, "url" => url, "state" => state, "draft" => draft, "ci" => %{"state" => "unknown", "failing" => []}}

  defp primary_pr(_snapshot, _merges), do: nil
  defp stale_sources(%{freshness: :stale}), do: ["history"]
  defp stale_sources(_history), do: []
  defp iso(%DateTime{} = date), do: DateTime.to_iso8601(date)
  defp iso(_date), do: nil
  defp version(payload), do: "sha256:" <> (:crypto.hash(:sha256, Jason.encode!(payload)) |> Base.encode16(case: :lower))
  defp failure(conn, status, code, message), do: conn |> put_status(status) |> json(%{error: %{code: code, message: message}})

  defp ticket_merges(identity) do
    repository = "#{identity.owner}/#{identity.repository}" |> String.downcase()
    identifier = identity.identifier

    RecentMergeStore.list()
    |> Enum.filter(fn merge ->
      String.downcase(merge.repository) == repository and (merge.ticket_id == identifier or identifier in merge.closing_issue_ids or identifier in merge.reconciled_ticket_ids)
    end)
    |> Enum.sort_by(&DateTime.to_unix(&1.merged_at))
  rescue
    _error -> []
  catch
    :exit, _reason -> []
  end

  defp rounds(snapshot, merges) do
    Enum.with_index(merges, 1)
    |> Enum.map(fn {merge, n} -> %{"n" => n, "branch" => merge.head_ref, "pr_number" => merge.number, "state" => "merged", "started_at" => nil, "ended_at" => iso(merge.merged_at)} end)
    |> case do
      [] -> linked_round(snapshot)
      items -> items
    end
  end

  defp linked_round(%{destinations: %{pull_requests: requests}}) do
    Enum.with_index(requests, 1)
    |> Enum.map(fn {pr, n} ->
      %{"n" => n, "branch" => nil, "pr_number" => pr.number, "state" => Atom.to_string(pr.state), "started_at" => nil, "ended_at" => if(pr.state == :merged, do: iso(pr.updated_at))}
    end)
  end

  defp linked_round(_snapshot), do: []

  defp timeline(entries, merges, commands) do
    merge_entries =
      Enum.with_index(merges, 1)
      |> Enum.map(fn {merge, n} ->
        %{"at" => iso(merge.merged_at), "kind" => "pr_merged", "round" => n, "label" => "PR ##{merge.number} merged", "detail" => %{"pr_number" => merge.number, "sha" => merge.merge_commit_sha}}
      end)

    (Enum.map(entries, &timeline_entry/1) ++ merge_entries ++ verdict_entries(commands))
    |> Enum.sort_by(&entry_key/1)
  end

  defp timeline_page(entries, limit, cursor) do
    before = decode_cursor(cursor)
    older = if before, do: Enum.filter(entries, &(entry_key(&1) < before)), else: entries
    page = Enum.take(older, -limit)
    next_cursor = if length(older) > length(page) and page != [], do: encode_cursor(hd(page)), else: nil
    %{entries: page, next_cursor: next_cursor}
  end

  defp entry_key(entry), do: {entry["at"] || "", Jason.encode!(entry)}

  defp encode_cursor(entry) do
    {at, tie} = entry_key(entry)
    Jason.encode!(%{"at" => at, "tie" => tie}) |> Base.url_encode64(padding: false)
  end

  defp decode_cursor(value) when is_binary(value) do
    case Base.url_decode64(value, padding: false) do
      {:ok, decoded} ->
        case Jason.decode(decoded) do
          {:ok, %{"at" => at, "tie" => tie}} when is_binary(at) and is_binary(tie) -> {at, tie}
          _invalid -> nil
        end

      _invalid ->
        nil
    end
  end

  defp decode_cursor(_value), do: nil

  defp ticket_commands(identifier) do
    case Commands.HostApi.list(ticket_scope(identifier), %{"limit" => "100"}) do
      {:ok, %{"commands" => commands}} -> commands
      _unavailable -> []
    end
  rescue
    _error -> []
  catch
    :exit, _reason -> []
  end

  defp verdict_entries(commands) do
    Enum.flat_map(commands, fn command ->
      answer = command["answer"]
      quote = answer["operator_quote"]

      if is_binary(quote) and quote != "" do
        [
          %{
            "at" => answer["accepted_at"],
            "kind" => "creator_verdict",
            "label" => verdict_label(command),
            "detail" => %{"decision_id" => command["decision_id"], "option" => answer["selected_option_id"], "quote" => quote, "relayed_by" => answer["relayed_by"]}
          }
        ]
      else
        []
      end
    end)
  end

  defp verdict_label(%{"state" => "rejected"}), do: "Needs changes"
  defp verdict_label(%{"state" => "answered", "answer" => %{"selected_option_id" => option}}) when is_binary(option), do: "Creator verdict: #{option}"
  defp verdict_label(_command), do: "Creator verdict"

  defp ticket_scope(identifier) do
    %{
      subject: "ticket-detail",
      tickets: [identifier],
      ticket_set: MapSet.new([String.downcase(identifier)]),
      labels: [],
      label_set: MapSet.new(),
      build_order: nil,
      expires_at: DateTime.add(DateTime.utc_now(), 1_800, :second)
    }
  end

  defp timeline_entry(%{"kind" => _kind} = entry), do: entry
  defp timeline_entry(entry), do: %{"at" => iso(entry.occurred_at || entry.observed_at), "kind" => Atom.to_string(entry.kind), "label" => entry.label, "detail" => safe_details(entry.details)}
  defp safe_details(details), do: Map.take(details, [:percent, :stage, :transition, :severity, :needs_attention]) |> stringify_keys()
  defp stringify_keys(map), do: Map.new(map, fn {key, value} -> {Atom.to_string(key), if(is_atom(value), do: Atom.to_string(value), else: value)} end)

  defp summary(snapshot, label, commands, merges) do
    workspace_summary = workspace_summary(snapshot.identity.identifier)
    pr_summary = pr_summary(snapshot)
    question = Enum.find_value(commands, & &1["question"])
    fallback = Enum.find_value(merges, &clean_summary(&1.summary)) || if(merges == [], do: snapshot.title, else: "#{snapshot.title}. A related pull request merged.")
    [workspace_summary, pr_summary, label, question, fallback] |> Enum.find(&(is_binary(&1) and String.trim(&1) != ""))
  end

  defp summary_sources(snapshot, label, commands, merges),
    do:
      ["issue"] ++
        if(is_binary(label) and label != "", do: ["progress"], else: []) ++
        if(commands == [], do: [], else: ["command"]) ++ if(merges == [], do: [], else: ["pr"]) ++ if(workspace_summary(snapshot.identity.identifier), do: ["workpad"], else: [])

  defp workspace_summary(identifier) do
    with {:ok, workspace} <- Workspace.Layout.workspace_path_for_issue(identifier, nil),
         path <- Path.join([workspace, "logs", "agent.md"]),
         %{messages: messages} <- AgentLog.read_workspace(workspace),
         true <- File.regular?(path) do
      messages |> Enum.reverse() |> Enum.find_value(&clean_summary(&1.body))
    else
      _missing -> nil
    end
  rescue
    _error -> nil
  end

  defp pr_summary(%{identity: %{owner: owner, repository: repository}, destinations: %{primary_pull_request: %{number: number}}}) do
    key = Aiur.GitHub.Access.key_for_repo(:pull_request, "#{owner}/#{repository}", number)

    case Aiur.GitHub.Access.fetch_resource(key) do
      {:ok, %{data: %{"body" => body}}} when is_binary(body) -> extract_pr_summary(body)
      _unavailable -> nil
    end
  end

  defp pr_summary(_snapshot), do: nil

  defp extract_pr_summary(body) do
    Regex.run(~r/##?\s*(?:TL;DR|Summary)\s*\n+([\s\S]*?)(?=\n##?\s|\z)/i, body, capture: :all_but_first)
    |> case do
      [text] -> clean_summary(text)
      _missing -> nil
    end
  end

  defp clean_summary(text) when is_binary(text) do
    text
    |> String.replace(~r/```[\s\S]*?```/, "")
    |> String.replace(~r/`[^`]*`/, "")
    |> String.replace(~r/\s+/, " ")
    |> String.trim()
    |> String.slice(0, 500)
    |> case do
      "" -> nil
      cleaned -> cleaned
    end
  end

  defp clean_summary(_text), do: nil

  defp live(identifier) do
    case AiurWeb.Presenter.issue_payload(identifier, Aiur.Project.whereis(Aiur.Orchestrator), 1_000) do
      {:ok, %{status: "running", running: running}} when is_map(running) ->
        %{"running" => true, "backend" => running[:backend], "last_activity_at" => running[:last_event_at], "activity" => running[:last_message]}

      _not_running ->
        %{"running" => false}
    end
  rescue
    _error -> %{"running" => false}
  catch
    :exit, _reason -> %{"running" => false}
  end
end
