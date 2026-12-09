defmodule AiurWeb.HeldAgentConversations do
  @moduledoc "Connects private held conversation policy to the project tracker, receipts and worker API."

  require Logger

  alias Aiur.{Config, ExecutorEvents, JsonStore, Orchestrator, Tracker}
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.Tracker.ConversationReceipts
  alias AiurWeb.Api.Usage.TicketSpendCap

  @id ~r/\Aheld-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/
  @context_ref ~r/\A[A-Za-z0-9._:-]{1,128}\z/

  @spec start(map(), keyword()) :: {:ok, map()} | {:error, term()}
  def start(params, opts) do
    with {:ok, ref} <- context_ref(params),
         {:ok, {owner, repo}} <- repository(opts),
         {:ok, plan} <- policy("start", %{now: now(opts), ttlSeconds: ttl(opts), repository: [owner, repo], prefix: prefix(opts)}),
         {:ok, path} <- ConversationReceipts.path(plan["marker"], opts),
         {:ok, ticket} <- file(plan["issue"], opts),
         receipt = Map.merge(ticket, %{"private_context_ref" => ref, "expires_at_ms" => plan["expires_at_ms"], "phase" => "held"}),
         :ok <- persist(path, receipt) do
      {:ok, response(plan["id"], receipt, "held")}
    end
  end

  @spec status(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def status(id, opts) do
    with {:ok, path} <- receipt_path(id, opts),
         {:ok, receipt} <- read(path),
         {:ok, %{"status" => status}} <- lifecycle(receipt, opts) do
      {:ok, response(id, receipt, status)}
    end
  end

  @doc "Status for a message: a releasing or released conversation reactivates its agent, so it needs a cap that is not exhausted."
  @spec message_status(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def message_status(id, opts) do
    case status(id, opts) do
      {:ok, %{status: "expired"}} -> {:error, :expired}
      {:ok, %{status: status, ticket: ticket}} = ok when status in ~w(releasing released) -> with :ok <- require_live_cap(ticket, opts), do: ok
      result -> result
    end
  end

  @spec release(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def release(id, opts) do
    with {:ok, path} <- receipt_path(id, opts) do
      :global.trans({{__MODULE__, path}, self()}, fn -> release_locked(id, path, opts) end, [node()])
    end
  end

  defp release_locked(id, path, opts) do
    with {:ok, receipt} <- read(path),
         {:ok, plan} <- lifecycle(receipt, opts),
         {:ok, status} <- apply_release(plan, path, receipt, opts) do
      {:ok, response(id, receipt, status)}
    end
  end

  defp apply_release(%{"release" => "reject"}, path, receipt, _opts), do: expire(path, receipt)

  defp apply_release(%{"release" => "noop"}, _path, _receipt, _opts), do: {:ok, "released"}

  defp apply_release(%{"release" => "admit"}, path, receipt, opts) do
    with :ok <- require_live_cap(receipt["ticket"], opts),
         {:ok, plan} <- lifecycle(receipt, opts),
         :ok <- record_release(plan, path, receipt) do
      queue_and_confirm(path, receipt, opts)
    end
  end

  defp apply_release(%{"release" => "retry"}, path, receipt, opts), do: with(:ok <- require_live_cap(receipt["ticket"], opts), do: queue_and_confirm(path, receipt, opts))

  defp queue_and_confirm(path, receipt, opts) do
    with :ok <- queue(receipt["ticket"], opts),
         :ok <- persist(path, %{receipt | "phase" => "released"}) do
      Keyword.get(opts, :refresh, &refresh/0).()
      notify_executor(receipt, opts)
      {:ok, "released"}
    end
  end

  # Persist admission before asking GitHub to queue the issue so a timed-out
  # write can be reconciled without consuming a second release.
  defp record_release(%{"release" => "admit"}, path, receipt), do: persist(path, %{receipt | "phase" => "releasing"})

  defp record_release(%{"release" => "reject"}, path, receipt), do: expire(path, receipt)

  defp expire(path, receipt) do
    with :ok <- persist(path, %{receipt | "phase" => "expired"}), do: {:error, :expired}
  end

  defp require_live_cap(ticket, opts) do
    case require_spend_cap(ticket, opts) do
      {:ok, %{"state" => "budget_exhausted"}} -> {:error, :spend_cap_exhausted}
      {:ok, %{"state" => "settled"}} -> {:error, :spend_cap_settled}
      {:ok, _cap} -> :ok
      error -> error
    end
  end

  defp require_spend_cap(ticket, opts) do
    case Keyword.get(opts, :spend_cap, &TicketSpendCap.fetch/1).(ticket) do
      {:ok, cap} -> {:ok, cap}
      {:error, :spend_cap_not_found} -> {:error, :spend_cap_required}
      {:error, _reason} = error -> error
    end
  catch
    :exit, _reason -> {:error, :spend_cap_unavailable}
  end

  defp queue(ticket, opts) do
    case Keyword.get(opts, :queue, &TicketTransition.write_state/3).(ticket, "todo", writer: :held_conversation_release, expected_state: :none) do
      :ok -> :ok
      {:error, {:stale_issue_state, :none, state}} when is_binary(state) -> :ok
      {:error, _reason} = error -> error
    end
  end

  # Best effort: the release is already durable, so a missed wake must not undo it.
  defp notify_executor(receipt, opts) do
    payload = %{ticket: receipt["ticket"], url: receipt["url"]}

    case Keyword.get(opts, :publish, &ExecutorEvents.publish/3).("executor.agent_conversation.started", payload, source: :internal) do
      {:ok, _id, _count} -> :ok
      :ok -> :ok
      other -> Logger.warning("held conversation release wake failed ticket=#{receipt["ticket"]} result=#{inspect(other)}")
    end
  catch
    :exit, reason -> Logger.warning("held conversation release wake failed ticket=#{receipt["ticket"]} reason=#{inspect(reason)}")
  end

  defp refresh do
    Orchestrator.request_refresh(Orchestrator.server())
  catch
    :exit, _reason -> :unavailable
  end

  defp file(%{"title" => title, "body" => body, "labels" => labels}, opts) do
    attrs = %{title: title, body: body, labels: labels}

    with {:ok, issue} <- Keyword.get(opts, :create_issue, &Tracker.create_issue/2).(attrs, caller: "agent_conversation_create", reason: "Private held agent conversation", publish_review: false),
         number when is_integer(number) or is_binary(number) <- issue["number"] || issue[:number] || issue[:identifier],
         url when is_binary(url) <- issue["url"] || issue[:url] do
      {:ok, %{"ticket" => to_string(number), "url" => url}}
    else
      {:error, _reason} = error -> error
      _invalid -> {:error, :invalid_ticket}
    end
  end

  defp read(path) do
    case JsonStore.read(path) do
      {:ok, %{"ticket" => ticket, "url" => url, "private_context_ref" => ref, "expires_at_ms" => expiry, "phase" => phase} = receipt}
      when is_binary(ticket) and is_binary(url) and is_binary(ref) and is_integer(expiry) and phase in ~w(held releasing released expired) ->
        {:ok, receipt}

      {:ok, nil} ->
        {:error, :not_found}

      _invalid ->
        {:error, :receipt_unavailable}
    end
  end

  defp persist(path, receipt), do: JsonStore.write(path, receipt, mode: 0o600)

  defp receipt_path(id, opts) do
    with true <- is_binary(id) and Regex.match?(@id, id),
         {:ok, {owner, repo}} <- repository(opts) do
      ConversationReceipts.path("<!-- aiur:held-conversation:#{owner}/#{repo}:#{id} -->", opts)
    else
      false -> {:error, :not_found}
      {:error, _reason} = error -> error
    end
  end

  defp context_ref(%{"private_context_ref" => ref}) when is_binary(ref) do
    if Regex.match?(@context_ref, ref), do: {:ok, ref}, else: {:error, :invalid_private_context_ref}
  end

  defp context_ref(_params), do: {:error, :invalid_private_context_ref}

  defp repository(opts) do
    Keyword.get(opts, :repository, &github_repository/0).()
  end

  defp github_repository do
    if Tracker.adapter() == Aiur.GitHub.Tracker, do: Aiur.GitHub.Config.configured_repo(), else: {:error, :repository_unavailable}
  end

  defp ttl(opts), do: Keyword.get_lazy(opts, :ttl_seconds, fn -> Config.settings!().held_conversation_ttl_seconds end)
  defp prefix(opts), do: Keyword.get_lazy(opts, :label_prefix, &Aiur.GitHub.Config.label_prefix/0)
  defp now(opts), do: Keyword.get(opts, :clock, fn -> System.system_time(:millisecond) end).()

  defp lifecycle(receipt, opts), do: policy("lifecycle", %{now: now(opts), receipt: Map.take(receipt, ["phase", "expires_at_ms"])})

  defp policy(operation, input) do
    script = Application.app_dir(:aiur, "priv/held_agent_conversations/policy.mts")

    with node when is_binary(node) <- System.find_executable("node"),
         {output, 0} <- System.cmd(node, [script, operation, Jason.encode!(input)], stderr_to_stdout: true) do
      Jason.decode(output)
    else
      _failure -> {:error, :policy_unavailable}
    end
  rescue
    _error in [ArgumentError, ErlangError] -> {:error, :policy_unavailable}
  end

  defp response(id, receipt, status) do
    path = "/api/v1/agent-conversations/#{id}"
    ticket = receipt["ticket"]

    %{
      conversation_id: id,
      private_context_ref: receipt["private_context_ref"],
      status: status,
      expires_at_ms: receipt["expires_at_ms"],
      ticket: ticket,
      url: receipt["url"],
      status_url: path,
      release: path <> "/release",
      messages: path <> "/messages",
      thread: "/api/v1/#{ticket}/thread",
      ticket_status: "/api/v1/#{ticket}",
      spend_cap: "/api/v1/#{ticket}/spend-cap"
    }
  end
end
