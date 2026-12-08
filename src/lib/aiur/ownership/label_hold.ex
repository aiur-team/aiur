defmodule Aiur.Ownership.LabelHold do
  @moduledoc """
  What the dispatch gate holds a ticket on when it has no owner record, so that
  `aiur ticket owner` and the decline alert can name it.

  Reuses the gate's own rules: the `nuc:*` compatibility alias and the `gateway:` label decisions
  of `Aiur.Ownership.Projection`.
  """

  alias Aiur.Ownership
  alias Aiur.Ownership.{LeaseGate, Projection}
  alias Aiur.Tracker

  @type t :: {:legacy_label, String.t()} | {:label_hint, String.t()} | {:assignment_request, [String.t()]} | {:ambiguous, atom()}

  @doc "The label hold on an unowned `issue` as seen by `self`, or nil when it is claimable."
  @spec of(Aiur.Issue.t(), map(), keyword()) :: t() | nil
  def of(issue, self, opts \\ []) do
    case Keyword.get(opts, :legacy_owner_fun, &LeaseGate.legacy_owner/1).(issue) do
      nil -> gateway_hold(Projection.reconcile(:unowned, %{labels: issue.labels, self: self}))
      label -> {:legacy_label, label}
    end
  end

  defp gateway_hold({:hint_other, slug}), do: {:label_hint, slug}
  defp gateway_hold({kind, _} = hold) when kind in [:assignment_request, :ambiguous], do: hold
  defp gateway_hold(_claimable), do: nil

  @doc """
  Reads the ticket's labels and returns `{:ok, hold | nil}`. With ownership off nothing is held,
  and a `pr-<N>` unit carries no labels, so neither reads the tracker.
  """
  @spec fetch(String.t(), map(), keyword()) :: {:ok, t() | nil} | {:unknown, term()}
  def fetch(ticket, self, opts \\ []) do
    enabled? = Keyword.get_lazy(opts, :ownership_enabled, &Ownership.enabled?/0)

    cond do
      not enabled? or String.starts_with?(ticket, "pr-") -> {:ok, nil}
      # The gate declines every ticket without an identity, so never report one as claimable.
      is_nil(self.gateway_id) or is_nil(self.daemon_key) -> {:unknown, :no_gateway_identity}
      true -> read(ticket, self, opts)
    end
  end

  defp read(ticket, self, opts) do
    case Keyword.get(opts, :fetch_fun, &Tracker.fetch_issue_states_by_ids/1).([ticket]) do
      {:ok, [issue | _]} -> {:ok, of(issue, self, opts)}
      {:ok, []} -> {:unknown, :ticket_not_found}
      {:error, reason} -> {:unknown, reason}
    end
  end

  @doc "One line naming the holder: an owner record, or the label that stands in for one."
  @spec describe(t() | map()) :: String.t()
  def describe({:legacy_label, "unknown:unreadable-settings"}), do: "unreadable settings (no owner record)"
  def describe({:legacy_label, label}), do: "label #{label} (another lifecycle prefix; no owner record)"
  def describe({:label_hint, slug}), do: "label gateway:#{slug} (no owner record)"
  def describe({:assignment_request, slugs}), do: "gateway label(s) #{Enum.join(slugs, ", ")} without a state label (no owner record)"
  def describe({:ambiguous, reason}), do: "ambiguous gateway labels: #{reason} (no owner record)"

  def describe(%{gateway_id: id, daemon_key: key} = record),
    do: "owner record #{Map.get(record, :gateway_label)} (#{id}) daemon #{key} epoch #{Map.get(record, :epoch)}"
end
