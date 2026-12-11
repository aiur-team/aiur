defmodule Aiur.Orchestrator.AuthorizationDecline do
  @moduledoc false

  require Logger

  @spec attach(term(), Aiur.Issue.t()) :: term()
  def attach(:unauthorized, issue), do: {:unauthorized, provenance(issue)}
  def attach({:authorization_deferred, cause}, issue), do: {:authorization_deferred, provenance(%{issue | dispatch_authorization_reason: cause})}
  def attach({:stale_after_revalidation, :unauthorized}, issue), do: attach(:unauthorized, issue)
  def attach({:stale_after_revalidation, {:authorization_deferred, _cause} = reason}, issue), do: attach(reason, issue)

  def attach(reason, _issue), do: reason

  @spec render(term()) :: String.t()
  def render({:waiting_state, state}), do: "waiting_state (state=#{state})"
  def render({:design_source, detail}), do: "design_source: #{detail}"
  def render({reason, detail}) when reason in [:unauthorized, :authorization_deferred], do: "#{reason} (#{value(detail)})"
  def render(reason) when is_atom(reason), do: Atom.to_string(reason)
  def render(reason), do: inspect(reason)

  @spec log(term(), Aiur.Issue.t()) :: :ok
  def log({reason, _} = decline, issue) when reason in [:unauthorized, :authorization_deferred, :waiting_state] do
    Logger.info("orchestrator.dispatch issue_id=#{inspect(issue.id)} issue_identifier=#{inspect(issue.identifier)} decline=#{render(decline)}")
  end

  def log(_reason, _issue), do: :ok

  @spec kind(term()) :: term()
  def kind({reason, _detail}) when reason in [:unauthorized, :authorization_deferred], do: reason
  def kind(reason), do: reason

  @spec status_detail(map()) :: String.t() | nil
  def status_detail(%{dispatch_decline_reason: {reason, _detail} = decline}) when reason in [:unauthorized, :authorization_deferred],
    do: "dispatch_decline=" <> render(decline)

  def status_detail(%{dispatch_authorization: :denied} = row), do: "dispatch_authorization=denied " <> provenance(row)
  def status_detail(_row), do: nil

  @spec evidence(map()) :: map()
  def evidence(issue) do
    Map.take(issue, [
      :dispatch_authorization,
      :dispatch_authorization_source,
      :dispatch_authorization_actor,
      :dispatch_authorization_label_event_id,
      :dispatch_authorization_reason
    ])
  end

  defp provenance(evidence) do
    "source=#{value(Map.get(evidence, :dispatch_authorization_source))} " <>
      "actor=#{value(Map.get(evidence, :dispatch_authorization_actor))} " <>
      "label_event_id=#{value(Map.get(evidence, :dispatch_authorization_label_event_id))} " <>
      "reason=#{value(Map.get(evidence, :dispatch_authorization_reason))}"
  end

  defp value(nil), do: "unknown"
  defp value(value) when is_atom(value), do: Atom.to_string(value)
  defp value(value) when is_binary(value), do: String.replace(value, ~r/\s/u, " ")
  defp value(value), do: inspect(value)
end
