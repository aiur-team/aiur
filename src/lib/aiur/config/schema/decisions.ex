defmodule Aiur.Config.Schema.Decisions do
  @moduledoc false

  @external_resource Path.relative_to(Path.join(__DIR__, "decisions_escalation.ex"), File.cwd!(), force: true)
  @external_resource Path.relative_to(Path.join(__DIR__, "decisions_native_capture.ex"), File.cwd!(), force: true)
  use Ecto.Schema

  import Ecto.Changeset

  alias Aiur.Config.Schema.Decisions.{Escalation, NativeCapture}
  alias Aiur.PathSafety
  require Escalation
  require NativeCapture

  @max_allowed_kinds 100
  @max_kind_length 100

  @primary_key false

  @type t :: %__MODULE__{
          artifact_roots: [Path.t()],
          decision_files: [String.t()],
          embed_hosts: [String.t()],
          escalation: Escalation.t(),
          native_capture: Aiur.Config.Schema.Decisions.NativeCapture.t(),
          require_option_media: boolean(),
          require_suggested_responses: boolean(),
          supervisor_allowed_kinds: [String.t()],
          supervisor_allow_non_reversible: boolean()
        }

  embedded_schema do
    # @config-reference config-configuration-17 decisions.require_suggested_responses
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-detail decisions.require_suggested_responses | boolean | false | Require 2–3 options and the recommendation first for `decision.requested` Commands. Default accepts requests with an informational warning; enable only after reviewing warning counts. Native and attention Commands are exempt. |
    field(:require_suggested_responses, :boolean, default: false)
    # @config-reference config-configuration-17 decisions.require_option_media
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-detail decisions.require_option_media | boolean | false | Refuse a `decision.requested` Command when any option has no media (an image path or URL), and tell the worker which options lack it. For projects where a person must see each option to choose. Native and attention Commands are exempt. |
    field(:require_option_media, :boolean, default: false)
    embeds_one(:native_capture, Aiur.Config.Schema.Decisions.NativeCapture, on_replace: :update, defaults_to_struct: true)
    embeds_one(:escalation, Aiur.Config.Schema.Decisions.Escalation, on_replace: :update, defaults_to_struct: true)
    # @config-reference config-configuration-17 decisions.supervisor_allowed_kinds
    # @config-detail decisions.supervisor_allowed_kinds | array | `[]` | Decision kinds an authenticated supervising Executor may answer. Empty means none. |
    field(:supervisor_allowed_kinds, {:array, :string}, default: [])
    # @config-reference config-configuration-17 decisions.supervisor_allow_non_reversible
    # @config-detail decisions.supervisor_allow_non_reversible | boolean | false | Allows supervisor policy to cover partially reversible or irreversible decisions. |
    field(:supervisor_allow_non_reversible, :boolean, default: false)
    # @config-reference config-configuration-17 decisions.embed_hosts
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-detail decisions.embed_hosts | array | `[]` | Hosts allowed to serve `embed` Command media (playable builds, interactive previews). A host matches exactly; list each subdomain you want to allow. Empty turns embeds off. |
    field(:embed_hosts, {:array, :string}, default: [])
    # @config-reference config-configuration-17 decisions.artifact_roots
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-detail decisions.artifact_roots | array | `[]` | Additional absolute directories for local Command artifacts and media. Use trusted directories below the filesystem root and keep their parent paths under operator control. |
    field(:artifact_roots, {:array, :string}, default: [])
    # @config-reference config-configuration-17 decisions.decision_files
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-detail decisions.decision_files | array | `[]` | Repository-relative decision files or globs, such as `docs/*/decisions.json`. A worker question already answered in one is not raised. See [settled answers](#settled-answers). |
    field(:decision_files, {:array, :string}, default: [])
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:supervisor_allowed_kinds, :supervisor_allow_non_reversible, :require_suggested_responses, :require_option_media, :embed_hosts, :artifact_roots, :decision_files], empty_values: [])
    |> cast_embed(:escalation)
    |> cast_embed(:native_capture)
    |> validate_change(:supervisor_allowed_kinds, &validate_allowed_kinds/2)
    |> update_change(:supervisor_allowed_kinds, &normalize_allowed_kinds/1)
    |> validate_change(:embed_hosts, &validate_embed_hosts/2)
    |> update_change(:embed_hosts, &normalize_allowed_kinds/1)
    |> validate_change(:artifact_roots, &validate_artifact_roots/2)
    |> validate_change(:decision_files, &validate_decision_files/2)
  end

  defp validate_decision_files(field, patterns) do
    if Enum.all?(patterns, &(&1 != "" and Path.type(&1) == :relative and ".." not in Path.split(&1))),
      do: [],
      else: [{field, "must contain repository-relative paths without .."}]
  end

  defp validate_artifact_roots(field, roots) do
    if Enum.all?(roots, &valid_artifact_root?/1), do: [], else: [{field, "must contain absolute directory paths below the filesystem root"}]
  end

  defp valid_artifact_root?(path) when is_binary(path) do
    String.valid?(path) and Path.type(path) == :absolute and not String.contains?(path, <<0>>) and
      match?({:ok, canonical} when canonical != "/", PathSafety.canonicalize(path))
  end

  defp valid_artifact_root?(_path), do: false

  @doc "True for a bare DNS host name: no scheme, port, path, wildcard or other characters."
  @spec bare_host?(term()) :: boolean()
  def bare_host?(host) when is_binary(host),
    do: Regex.match?(~r/\A[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+\z/i, host)

  def bare_host?(_host), do: false

  # Embed hosts match exactly, so each entry must be a bare host name.
  defp validate_embed_hosts(field, hosts) do
    if Enum.all?(hosts, &(is_binary(&1) and bare_host?(String.trim(&1)))),
      do: [],
      else: [{field, "must contain bare host names such as play.example.com"}]
  end

  defp validate_allowed_kinds(field, kinds) when length(kinds) > @max_allowed_kinds do
    [{field, "must contain at most #{@max_allowed_kinds} kinds"}]
  end

  defp validate_allowed_kinds(field, kinds) do
    if Enum.all?(kinds, &valid_kind?/1) do
      []
    else
      [{field, "must contain non-empty kinds of at most #{@max_kind_length} characters without control characters"}]
    end
  end

  defp valid_kind?(kind) when is_binary(kind) do
    trimmed = String.trim(kind)
    trimmed != "" and String.length(trimmed) <= @max_kind_length and not unsafe_control_chars?(kind)
  end

  defp valid_kind?(_kind), do: false

  defp normalize_allowed_kinds(kinds) do
    kinds
    |> Enum.map(&(String.trim(&1) |> String.downcase()))
    |> Enum.uniq()
    |> Enum.sort()
  end

  defp unsafe_control_chars?(text) do
    text
    |> String.to_charlist()
    |> Enum.any?(&(&1 < 0x20 or &1 == 0x7F))
  end
end
