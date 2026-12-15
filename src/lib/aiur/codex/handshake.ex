defmodule Aiur.Codex.Handshake do
  @moduledoc """
  Codex initialize, thread establishment, and first-turn sequencing.
  """

  require Logger

  alias Aiur.AppServer.Messages
  alias Aiur.Codex.{Frames, Rpc, TurnOverrides}
  alias Aiur.Perf

  @account_read_timeout_ms 1_000
  @rate_limits_read_timeout_ms 1_000
  @account_read_auth_modes %{
    "amazonBedrock" => "bedrockApiKey",
    "apiKey" => "apikey",
    "chatgpt" => "chatgpt"
  }

  @spec establish(port() | pid(), Path.t(), map(), String.t() | nil, keyword()) ::
          {:ok, String.t(), boolean()} | {:error, term()}
  def establish(port, workspace, session_policies, resume_thread_id, opts \\ []) do
    with :ok <- send_initialize(port, opts),
         {:ok, thread_id, resumed?, _service_tier} <-
           start_or_resume_thread(port, workspace, session_policies, resume_thread_id, opts) do
      {:ok, thread_id, resumed?}
    end
  end

  @spec establish_with_rate_limits(
          port() | pid(),
          Path.t(),
          map(),
          String.t() | nil,
          keyword()
        ) ::
          {:ok, String.t(), boolean(), boolean(), String.t() | nil} | {:error, term()}
  def establish_with_rate_limits(port, workspace, session_policies, resume_thread_id, opts \\ []) do
    with {:ok, initialize_response} <- initialize(port, opts),
         {:ok, thread_id, resumed?, service_tier} <-
           start_or_resume_thread(port, workspace, session_policies, resume_thread_id, opts) do
      {:ok, thread_id, resumed?, supports_rate_limits?(initialize_response), service_tier}
    end
  end

  # The fourth element is the service tier the app-server reports for the
  # thread. A thread keeps its tier, so a resumed thread can report `priority`
  # even when Aiur no longer asks for it.
  @spec start_or_resume_thread(port() | pid(), Path.t(), map(), nil | String.t(), keyword()) ::
          {:ok, String.t(), boolean(), String.t() | nil} | {:error, term()}
  def start_or_resume_thread(port, workspace, session_policies, resume_thread_id, opts \\ [])

  def start_or_resume_thread(port, workspace, session_policies, nil, opts) do
    with {:ok, thread_id, service_tier} <- start_thread(port, workspace, session_policies, opts) do
      {:ok, thread_id, false, service_tier}
    end
  end

  def start_or_resume_thread(port, workspace, session_policies, resume_thread_id, opts)
      when is_binary(resume_thread_id) do
    resumed = resume_thread(port, workspace, session_policies, resume_thread_id, opts)

    case resume_outcome(resumed, resume_thread_id) do
      {:resumed, thread_id} ->
        Logger.info("Codex resumed prior thread thread_id=#{thread_id} (no cold start)")
        {:ok, thread_id, true, elem(resumed, 2)}

      {:fresh, thread_id} ->
        # codex handed back a thread other than the one we asked to resume, so
        # we did NOT actually rejoin the prior conversation. Report resumed?
        # false so the first turn replays the full cold-start prompt instead of
        # a context-free continuation prompt against an unfamiliar thread.
        Logger.warning("Codex thread/resume returned a different thread_id (requested=#{resume_thread_id} got=#{thread_id}); treating as a clean start")
        {:ok, thread_id, false, elem(resumed, 2)}

      {:fallback, reason} ->
        Logger.warning("Codex thread/resume failed for thread_id=#{resume_thread_id} (#{inspect(reason)}); falling back to a clean thread/start")
        Perf.event(:codex_resume_fallback, thread_id: resume_thread_id, reason: inspect(reason))

        with {:ok, thread_id, service_tier} <- start_thread(port, workspace, session_policies, opts) do
          {:ok, thread_id, false, service_tier}
        end
    end
  end

  @doc false
  @spec resume_outcome({:ok, String.t()} | {:ok, String.t(), String.t() | nil} | {:error, term()}, String.t()) ::
          {:resumed, String.t()} | {:fresh, String.t()} | {:fallback, term()}
  def resume_outcome({:ok, thread_id, _service_tier}, resume_thread_id), do: resume_outcome({:ok, thread_id}, resume_thread_id)
  def resume_outcome({:ok, resume_thread_id}, resume_thread_id), do: {:resumed, resume_thread_id}
  def resume_outcome({:ok, other_thread_id}, _resume_thread_id), do: {:fresh, other_thread_id}
  def resume_outcome({:error, reason}, _resume_thread_id), do: {:fallback, reason}

  @spec start_thread(port() | pid(), Path.t(), map(), keyword()) :: {:ok, String.t(), String.t() | nil} | {:error, term()}
  def start_thread(port, workspace, session_policies, opts \\ []) do
    thread_init(port, Frames.thread_init_frame(nil, workspace, session_policies), opts)
  end

  @spec resume_thread(port() | pid(), Path.t(), map(), String.t(), keyword()) ::
          {:ok, String.t(), String.t() | nil} | {:error, term()}
  def resume_thread(port, workspace, session_policies, resume_thread_id, opts \\ []) do
    thread_init(port, Frames.thread_init_frame(resume_thread_id, workspace, session_policies), opts)
  end

  @spec send_thread_init(port() | pid(), map(), keyword()) :: {:ok, String.t()} | {:error, term()}
  def send_thread_init(port, frame, opts \\ []) do
    with {:ok, thread_id, _service_tier} <- thread_init(port, frame, opts), do: {:ok, thread_id}
  end

  defp thread_init(port, frame, opts) do
    Rpc.send_message(port, frame)
    response = Rpc.await_startup_response(port, Frames.thread_start_id(), Keyword.put(opts, :method, frame["method"]))

    with {:ok, thread_id} <- parse_thread_response(response) do
      report_thread_settings(response, opts)
      {:ok, thread_id, thread_service_tier(response)}
    end
  rescue
    ArgumentError -> {:error, :port_closed}
  end

  defp report_thread_settings({:ok, payload}, opts) do
    if callback = opts[:on_thread_settings], do: callback.(Map.take(payload, ["model", "reasoningEffort"]))
  end

  defp report_thread_settings(_response, _opts), do: :ok

  defp thread_service_tier({:ok, %{"serviceTier" => tier}}) when is_binary(tier) and tier != "", do: tier
  defp thread_service_tier(_response), do: nil

  @spec parse_thread_response({:ok, map()} | {:error, term()}) :: {:ok, String.t()} | {:error, term()}
  def parse_thread_response({:ok, %{"thread" => %{"id" => thread_id}}}), do: {:ok, thread_id}
  def parse_thread_response({:ok, %{"thread" => thread_payload}}), do: {:error, {:invalid_thread_payload, thread_payload}}
  def parse_thread_response(other), do: other

  @spec send_initialize(port() | pid(), keyword()) :: :ok | {:error, term()}
  def send_initialize(port, opts \\ []) do
    case initialize(port, opts) do
      {:ok, _response} -> :ok
      {:error, _reason} = error -> error
    end
  end

  defp initialize(port, opts) do
    Rpc.send_message(port, Messages.initialize_frame())

    with {:ok, response} <- Rpc.await_startup_response(port, Messages.initialize_id(), Keyword.put(opts, :method, "initialize")) do
      Rpc.send_message(port, Messages.initialized_frame())
      {:ok, response}
    end
  rescue
    # The agent process can exit at any point (e.g. it crashed on boot);
    # Port.command/2 then raises ArgumentError on the closed port. Surface it as
    # a handled {:error, :port_closed} — `do_start_session/1` already routes that
    # — instead of crashing the run. Mirrors send_operator_message/interrupt_turn.
    ArgumentError -> {:error, :port_closed}
  end

  # `codexHome` is required by Codex's real initialize response. Small fake
  # app-server fixtures and older wrappers omit it, so avoid optional account
  # reads they cannot consume without changing their startup protocol.
  defp supports_rate_limits?(%{"codexHome" => home}) when is_binary(home), do: true
  defp supports_rate_limits?(_response), do: false

  @doc "Read the authenticated Codex account's current rate-limit windows."
  @spec read_rate_limits(port() | pid(), keyword()) :: {:ok, map()} | {:error, term()}
  def read_rate_limits(port, opts \\ []) do
    Rpc.send_message(port, Frames.rate_limits_read_frame())

    case Rpc.await_response(
           port,
           Frames.rate_limits_read_id(),
           @rate_limits_read_timeout_ms,
           Keyword.put(opts, :sensitive_response?, true)
         ) do
      {:ok, %{"rateLimits" => rate_limits} = response} when is_map(rate_limits) -> {:ok, response}
      {:ok, payload} -> {:error, {:invalid_rate_limits_payload, payload}}
      {:error, _reason} = error -> error
    end
  rescue
    ArgumentError -> {:error, :port_closed}
  end

  @doc "Read a privacy-reduced account binding seed from the trusted app-server."
  @spec read_account(port() | pid(), keyword()) ::
          {:ok, %{auth_mode: String.t() | nil}} | {:error, term()}
  def read_account(port, opts \\ []) do
    Rpc.send_message(port, Frames.account_read_frame())

    case Rpc.await_response(port, Frames.account_read_id(), @account_read_timeout_ms, Keyword.put(opts, :sensitive_response?, true)) do
      {:ok, response} -> {:ok, account_binding_seed(response)}
      {:error, {:unsafe_hosted_authentication, _provider, _class} = reason} -> {:error, reason}
      {:error, _reason} -> {:error, :account_read_failed}
    end
  rescue
    ArgumentError -> {:error, :port_closed}
  end

  defp account_binding_seed(%{"account" => %{"type" => type}}) do
    %{auth_mode: Map.get(@account_read_auth_modes, type)}
  end

  defp account_binding_seed(_response), do: %{auth_mode: nil}

  @spec start_turn(map(), String.t(), map()) :: {:ok, String.t()} | {:error, term()}
  def start_turn(
        %{
          port: port,
          thread_id: thread_id,
          workspace: workspace,
          approval_policy: approval_policy,
          turn_sandbox_policy: turn_sandbox_policy
        } = session,
        prompt,
        issue
      ) do
    overrides = TurnOverrides.params(session, issue)
    frame = Frames.turn_start_frame(thread_id, prompt, issue, workspace, approval_policy, turn_sandbox_policy, overrides)
    Rpc.send_message(port, frame)

    case Rpc.await_startup_response(port, Frames.turn_start_id(),
           method: frame["method"],
           on_notification: Map.get(session, :account_generation_notification_handler, fn _payload -> :ignore end)
         ) do
      {:ok, %{"turn" => %{"id" => turn_id}}} -> {:ok, turn_id}
      other -> other
    end
  rescue
    error in Aiur.CodingAgent.ConversationEffort.Error -> {:error, {:conversation_effort, error.reason}}
    ArgumentError -> {:error, :port_closed}
  end
end
