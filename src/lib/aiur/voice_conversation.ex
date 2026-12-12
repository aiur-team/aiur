defmodule Aiur.VoiceConversation do
  @moduledoc "Host configuration and lifecycle seam for the read-only Executor voice prototype."

  alias Aiur.Config
  alias Aiur.VoiceConverse.Host.Config, as: HostConfig
  alias Aiur.VoiceConverse.Host.Credentials

  @instance Aiur.VoiceConversation.Instance

  @spec print_transcripts(Path.t(), [String.t()]) :: 0 | 1 | 64
  defdelegate print_transcripts(root, args), to: VoiceConverse.Transcripts, as: :print

  @spec list_transcripts(Path.t(), keyword()) :: {:ok, [map()], String.t() | nil} | {:error, term()}
  defdelegate list_transcripts(root, opts), to: VoiceConverse.TranscriptIndex, as: :list

  @spec transcript(Path.t(), String.t()) :: {:ok, map()} | {:error, term()}
  defdelegate transcript(root, conversation_id), to: VoiceConverse.TranscriptIndex, as: :conversation

  @spec transcript_records(Path.t(), String.t(), keyword()) :: {:ok, [map()], non_neg_integer() | nil} | {:error, term()}
  defdelegate transcript_records(root, conversation_id, opts), to: VoiceConverse.TranscriptIndex, as: :get

  @spec delete_transcript(Path.t(), String.t(), keyword()) :: :ok | {:error, term()}
  defdelegate delete_transcript(root, conversation_id, opts), to: VoiceConverse.TranscriptStore, as: :delete

  @spec instance() :: module()
  def instance, do: @instance

  @spec config() :: {:ok, VoiceConverse.Config.t()} | {:error, term()}
  def config do
    HostConfig.build(Config.voice_conversation())
  end

  @doc "Maps resolved host settings without fetching or retaining a credential."
  @spec build_config(map(), Path.t()) :: {:ok, VoiceConverse.Config.t()} | {:error, term()}
  defdelegate build_config(settings, transcript_root), to: HostConfig, as: :build

  @spec child_specs() :: [Supervisor.child_spec() | {module(), term()}]
  def child_specs do
    case config() do
      {:ok, config} -> [{Registry, keys: :unique, name: Aiur.VoiceConverse.Host.AgentChannel.Registry}, Aiur.VoiceConverse.Host.Telemetry, {VoiceConverse, config}]
      {:error, reason} -> raise ArgumentError, "invalid voice conversation configuration: #{inspect(reason)}"
    end
  end

  @spec availability() :: :ok | {:unavailable, term()}
  def availability do
    with {:ok, config} <- config(),
         :ok <- VoiceConverse.availability(config),
         {:ok, :present} <- Credentials.fetch(provider_id(config.provider), :probe) do
      :ok
    else
      {:error, :missing} -> {:unavailable, :missing_credentials}
      {:error, reason} -> {:unavailable, reason}
      unavailable -> unavailable
    end
  end

  @spec start_session(pid(), keyword()) :: {:ok, String.t()} | {:error, term()}
  def start_session(owner, opts \\ []) when is_pid(owner) do
    with {:ok, config} <- config(),
         provider when not is_nil(provider) <- Keyword.get(opts, :provider, config.provider),
         {:ok, :present} <- Credentials.fetch(provider_id(provider), :probe) do
      VoiceConverse.start_session(@instance, :executor, Keyword.put(opts, :client, owner))
    else
      _ -> {:error, :unconfigured}
    end
  end

  @spec push_audio(String.t(), String.t()) :: :ok | {:error, :not_found}
  def push_audio(id, audio), do: VoiceConverse.push_audio(@instance, id, audio)

  @spec end_session(String.t(), atom()) :: :ok | {:error, :not_found}
  def end_session(id, reason \\ :user_end), do: VoiceConverse.end_session(@instance, id, reason)

  defp provider_id({module, _opts}), do: module.descriptor().id
  defp provider_id(module), do: module.descriptor().id
end
