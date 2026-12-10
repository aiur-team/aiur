defmodule Aiur.GitHub.LabelNames do
  @moduledoc false

  # Static marker labels. NOT lifecycle states — the orchestrator never treats
  # these as dispatch states. Owner-valued Executor labels are dynamic and are
  # ensured by `aiur take` when one is written.
  @watch_suffix "watch"
  @paused_suffix "paused"
  @parked_suffix "parked"
  @executor_suffix "executor"
  @queued_suffix "queued"
  @rate_limit_fallback_suffix "rate-limit-fallback"
  @premise_changed_suffix "premise-changed"
  @marker_suffixes [
    @watch_suffix,
    @paused_suffix,
    @parked_suffix,
    @queued_suffix,
    @rate_limit_fallback_suffix,
    @premise_changed_suffix,
    "conversation"
  ]

  @reason_modifier_suffixes ~w(merge-queued ci-red paused-usage-limit paused-decision paused-agent retrying blocked handed-off)

  @spec reason_modifier_suffixes() :: [String.t()]
  def reason_modifier_suffixes, do: @reason_modifier_suffixes

  @doc "The opt-in PR-watch marker label, given the prefix (e.g. `agent:watch`)."
  @spec watch_labels(String.t()) :: [String.t()]
  def watch_labels(prefix), do: ["#{prefix}:#{@watch_suffix}"]

  @doc "The per-issue pause override marker label, given the prefix (e.g. `agent:paused`)."
  @spec paused_labels(String.t()) :: [String.t()]
  def paused_labels(prefix), do: ["#{prefix}:#{@paused_suffix}"]

  @doc "The explicit operator-held marker label, given the prefix (e.g. `agent:parked`)."
  @spec parked_labels(String.t()) :: [String.t()]
  def parked_labels(prefix), do: ["#{prefix}:#{@parked_suffix}"]

  @doc "Prefix for the owner-valued Executor hold marker."
  @spec executor_label_prefix(String.t()) :: String.t()
  def executor_label_prefix(prefix), do: "#{prefix}:#{@executor_suffix}:"

  @doc "The build-queue marker label, given the prefix (e.g. `agent:queued`)."
  @spec queued_labels(String.t()) :: [String.t()]
  def queued_labels(prefix), do: ["#{prefix}:#{@queued_suffix}"]

  @doc "The marker that records ownership of an automatic usage-limit fallback."
  @spec rate_limit_fallback_marker_labels(String.t()) :: [String.t()]
  def rate_limit_fallback_marker_labels(prefix), do: ["#{prefix}:#{@rate_limit_fallback_suffix}"]

  @doc "Suffix of the marker set on a ticket whose `Premises:` decision changed."
  @spec premise_changed_suffix() :: String.t()
  def premise_changed_suffix, do: @premise_changed_suffix

  # Labels retired from the lifecycle. A state write drops them (#8754).
  @retired_suffixes ["body-fix"]

  @doc "Retired labels, given the prefix (e.g. `agent:body-fix`), dropped on every state write."
  @spec retired_labels(String.t()) :: [String.t()]
  def retired_labels(prefix), do: Enum.map(@retired_suffixes, &"#{prefix}:#{&1}")

  @spec marker_labels(String.t()) :: [String.t()]
  def marker_labels(prefix), do: Enum.map(@marker_suffixes, &"#{prefix}:#{&1}")

  @spec reason_modifier_suffix?(term()) :: boolean()
  def reason_modifier_suffix?(suffix) when is_binary(suffix), do: String.downcase(String.trim(suffix)) in @reason_modifier_suffixes
  def reason_modifier_suffix?(_suffix), do: false

  @doc "Whether a prefixed-label suffix is a marker rather than a workflow state."
  @spec marker_suffix?(term()) :: boolean()
  def marker_suffix?(suffix) when is_binary(suffix),
    do: marker_name?(String.downcase(String.trim(suffix))) or reason_modifier_suffix?(suffix)

  def marker_suffix?(_suffix), do: false

  defp marker_name?("executor:" <> _owner), do: true
  defp marker_name?("executor"), do: true
  # Existing tickets can retain this retired label. It must not shadow their workflow state.
  defp marker_name?("body-fix"), do: true
  defp marker_name?(suffix), do: suffix in @marker_suffixes
end
