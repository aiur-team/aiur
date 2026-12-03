defmodule AiurWeb.GithubWebhookController do
  @moduledoc """
  Admits signature-verified GitHub and gateway deliveries through the same
  durable delivery-ID, semantic-event and label-ordering checks. Consumption
  runs asynchronously. Ingress never waits on a gateway's acknowledgment.
  """

  use Phoenix.Controller, formats: [:json]

  require Logger

  alias Aiur.Events.GithubWebhook, as: Delivery
  alias Aiur.Events.GithubWebhook.Normalizer
  alias Aiur.Project.{Context, Registry}
  alias Aiur.Webhooks.{DeliveryLog, Ingest, Relay}
  alias AiurWeb.GithubWebhook
  alias Plug.Conn

  @accepted_body ~s({"status":"accepted"})

  # Comfortably inside GitHub's 10s abandon-and-retry deadline, leaving room for
  # the body read and signature verification that already ran.
  @admission_timeout_ms 5_000

  @spec create(Conn.t(), map()) :: Conn.t()
  def create(conn, _params) do
    admission =
      case parsed_delivery(conn) do
        {:ok, event_type, payload} -> dispatch(conn, event_type, payload, project_for_payload(payload))
        {:error, reason} -> drop_unusable(reason)
      end

    conn
    |> Conn.put_private(GithubWebhook.admission_key(), admission)
    |> Conn.put_resp_content_type("application/json")
    |> Conn.send_resp(202, @accepted_body)
  end

  @spec receive_relay(Conn.t(), map()) :: Conn.t()
  def receive_relay(conn, _params) do
    with id when is_binary(id) and id != "" <- delivery_id(conn),
         {:ok, event_type, payload} <- parsed_delivery(conn),
         {:ok, project} <- local_project(payload),
         admission <- dispatch(conn, event_type, payload, project),
         true <- acknowledged?(admission) do
      gateway_id = conn.assigns.webhook_gateway_id
      conn |> Conn.put_status(202) |> json(%{status: "accepted", gateway_id: gateway_id})
    else
      _unaccepted -> Conn.send_resp(conn, 422, "Unaccepted relay")
    end
  end

  defp acknowledged?({:process, _}), do: true
  defp acknowledged?({:drop, reason, _}), do: reason in [:duplicate_delivery, :duplicate_event, :stale_state]

  defp parsed_delivery(conn) do
    with {:ok, event_type} <- event_type(conn), {:ok, payload} <- GithubWebhook.payload(conn), do: {:ok, event_type, payload}
  end

  defp drop_unusable(reason) do
    Logger.warning("[github-webhook] unusable delivery reason=#{inspect(reason)}")
    {:drop, reason, %{}}
  end

  defp dispatch(conn, event_type, payload, project) do
    admission = admit(delivery_id(conn), event_type, payload)
    log_admission(admission)
    process(admission, conn, event_type, payload, project)
  end

  defp process({:process, decision} = admission, conn, event_type, payload, project) do
    at = conn.assigns[:webhook_relay_at] || DateTime.utc_now()
    unless conn.assigns[:webhook_relay_at], do: offer_relay(conn, payload, at)

    case deliver(event_type, payload, decision.delivery_id, at, project) do
      :error -> {:drop, :consumer_unavailable, %{}}
      _started -> admission
    end
  end

  defp process(admission, _conn, _event_type, _payload, _project), do: admission

  defp local_project(payload) do
    case project_for_payload(payload) do
      %Aiur.Project{} = project -> {:ok, project}
      nil -> local_single_project(payload)
    end
  end

  defp local_single_project(payload) do
    with [] <- Registry.project_ids(),
         {:ok, _repo} <- Context.without(fn -> Normalizer.tracked_repo(payload) end) do
      {:ok, nil}
    else
      _not_local -> :untracked
    end
  end

  defp project_for_payload(payload) do
    case GithubWebhook.repository(payload) do
      nil -> nil
      repo -> Registry.project(repo)
    end
  end

  defp offer_relay(conn, payload, at) do
    with repo when is_binary(repo) <- GithubWebhook.repository(payload),
         id when is_binary(id) and id != "" <- delivery_id(conn),
         body when is_binary(body) <- conn.private[GithubWebhook.raw_body_key()] do
      keys = ~w(content-type x-github-event x-github-delivery x-hub-signature-256)
      headers = Enum.filter(conn.req_headers, fn {key, _value} -> key in keys end)
      server = Application.get_env(:aiur, :webhook_relay_server, Relay)
      Relay.offer(%{repo: repo, body: body, headers: headers, received_at: DateTime.to_unix(at, :millisecond)}, server)
    end
  end

  defp admit(delivery_id, event_name, payload) do
    store = store()
    task = Task.async(fn -> Ingest.accept(delivery_id, event_name, payload, store: store) end)

    case Task.yield(task, admission_timeout_ms()) || Task.shutdown(task, :brutal_kill) do
      {:ok, admission} ->
        admission

      _timeout_or_exit ->
        Logger.warning("[github-webhook] admission timed out; failing open delivery=#{delivery_id || "unknown"}")
        {:process, %{delivery_id: delivery_id, event: event_name, semantic_key: nil, label_state: nil}}
    end
  end

  defp log_admission({:process, admission}) do
    Logger.info("[github-webhook] admitted delivery=#{admission.delivery_id || "unknown"} event=#{admission.event}")
  end

  defp log_admission({:drop, reason, meta}) do
    Logger.info("[github-webhook] dropped reason=#{reason} #{inspect(meta)}")
  end

  # Overridable so a test can point the receiver at its own store rather than
  # the supervised daemon-wide one, matching how the verification plug takes its
  # alert function.
  defp store, do: Application.get_env(:aiur, :webhook_delivery_log, DeliveryLog)

  defp admission_timeout_ms, do: Application.get_env(:aiur, :webhook_admission_timeout_ms, @admission_timeout_ms)

  defp deliver(event_type, payload, delivery_id, at, project) do
    case Application.get_env(:aiur, :github_webhook_deliver_fun) do
      fun when is_function(fun, 3) -> fun.(event_type, payload, delivery_id)
      fun when is_function(fun, 2) -> fun.(event_type, payload)
      _unset -> deliver_async(event_type, payload, delivery_id, at, project)
    end
  end

  # `start_child/2` rather than `async_nolink/2`: the outcome map is consumed by
  # nobody here, and an unawaited task must not leave a stray reply message in
  # the request process. `handle_delivery/3` already contains its own failures,
  # so a crash here means the supervisor itself is unavailable.
  defp deliver_async(event_type, payload, delivery_id, at, project) do
    run = fn -> Context.with_project(project, fn -> Delivery.handle_delivery(event_type, payload, delivery_id: delivery_id, at: at) end) end

    case Task.Supervisor.start_child(Aiur.TaskSupervisor, run) do
      {:ok, _pid} ->
        :ok

      other ->
        Logger.error("[github-webhook] could not start delivery task result=#{inspect(other)}")
        :error
    end
  end

  defp delivery_id(conn) do
    case Conn.get_req_header(conn, "x-github-delivery") do
      [value | _rest] -> value
      [] -> nil
    end
  end

  defp event_type(conn) do
    case Conn.get_req_header(conn, "x-github-event") do
      [event_type | _rest] when is_binary(event_type) and event_type != "" -> {:ok, event_type}
      _missing -> {:error, :missing_event_type}
    end
  end
end
