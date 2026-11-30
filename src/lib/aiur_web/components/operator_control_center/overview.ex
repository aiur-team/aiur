defmodule AiurWeb.OperatorControlCenter.Overview do
  @moduledoc false

  use Phoenix.Component

  alias Aiur.Orchestrator.ResourceEnvelope
  alias AiurWeb.OperatorControlCenter.DecisionPath

  @spec build_release_line() :: String.t()
  defdelegate build_release_line(), to: Aiur.MainLineBuild, as: :age_line

  attr(:decisions, :list, default: [])
  attr(:retained_counts, :map, required: true)
  # Routes outside the dashboard LiveView cannot patch into /commands; they
  # live-navigate instead. Same live session either way, so no full page load.
  attr(:navigate, :boolean, default: false)

  @spec decisions_banner(map()) :: Phoenix.LiveView.Rendered.t()
  def decisions_banner(assigns) do
    assigns =
      assigns
      |> assign(:blocking, Map.get(assigns.retained_counts, :needs_you_blocking))
      |> assign(:open, Map.get(assigns.retained_counts, :needs_you))
      |> assign(:health, get_in(assigns.retained_counts, [:health, :status]))

    ~H"""
    <.link
      :if={is_integer(@open) and @open > 0}
      patch={!@navigate && DecisionPath.inbox(:needs_you)}
      navigate={@navigate && DecisionPath.inbox(:needs_you)}
      id="decisions-banner"
      class={["decisions-banner", @blocking > 0 && "blocking"]}
      aria-label={"#{@open} Commands awaiting you, #{@blocking} blocking"}
    >
      <span class="decision-banner-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
      </span>
      <span class="decision-banner-body">
        <strong>{banner_title(@blocking, @open)}</strong>
      </span>
      <span class="decision-banner-cta">
        Issue commands
        <span class="cta-chevron" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </span>
      </span>
    </.link>
    <%!-- The banner is on every route now, so this degraded copy has to be true
          on every route. It used to promise "the priority overview is still
          shown", which is a Commands-page fact: on Analytics, Build Order and
          Stream Deck there is no priority overview to fall back to, and a
          degraded surface that states a wrong reason is worse than one that
          only says the number is missing. --%>
    <div :if={!is_integer(@open)} class="readonly-banner" role="status" aria-live="polite">
      <span aria-hidden="true">◉</span>
      <span>
        <b>Command counts unavailable.</b>
        This page cannot show how many units are awaiting commands. Open Commands to work the queue directly.
      </span>
    </div>
    <div :if={@health == :partial and is_integer(@open)} class="readonly-banner" role="status" aria-live="polite">
      <span aria-hidden="true">◉</span>
      <span><b>Partial Command counts.</b> Counts are at least this high.</span>
    </div>
    """
  end

  attr(:capacity, :map, required: true)

  @spec dispatch_ceiling(map()) :: Phoenix.LiveView.Rendered.t()
  def dispatch_ceiling(assigns) do
    assigns = assign(assigns, :binding, ResourceEnvelope.label(assigns.capacity))

    ~H"""
    <p :if={@binding} id="dispatch-ceiling">
      <strong>Dispatch ceiling {@capacity.effective}</strong> · {@binding}
    </p>
    """
  end

  attr(:error, :map, required: true)

  @spec error(map()) :: Phoenix.LiveView.Rendered.t()
  def error(assigns) do
    ~H"""
    <section :if={reportable?(@error)} class="error-card" role="alert">
      <h2>{error_title(@error[:code])}</h2>
      <p>{error_detail(@error[:code], @error[:message])}</p>
      <p class="error-code"><strong>{@error[:code]}:</strong> {@error[:message]}</p>
    </section>
    """
  end

  # A run that has not published its first fleet snapshot is an expected moment
  # after a restart, not something the operator has to be told about: the Units
  # catalog below already reports that the fleet view is unavailable. Only the
  # notice goes — `snapshot_unpublished` still travels in the payload, where the
  # API contract and the catalog's own stale state read it.
  defp reportable?(%{code: "snapshot_unpublished"}), do: false
  defp reportable?(error), do: not is_nil(error)

  # A published-but-aged fleet view is never "unavailable": it is last-known-good
  # data with an age. Only a producer with nothing published reaches `error/1`.
  defp error_title("orchestrator_unavailable"), do: "No fleet data"
  defp error_title("snapshot_unavailable"), do: "Could not read the fleet"
  defp error_title(_code), do: "No fleet data"

  # Every detail line must be derivable from the code it is given. Naming a
  # subsystem that was never observed is the defect this component exists to
  # remove: an unverified "the Orchestrator is not reachable" is the same shape
  # as the "current-run membership is healthy" that once explained a missing
  # snapshot.
  defp error_detail("orchestrator_unavailable", _message),
    do: "The Orchestrator is not reachable and there is no earlier fleet data to show."

  # `snapshot_unavailable` is raised by the read-model composition itself, not by
  # the Orchestrator, so it says nothing about whether the Orchestrator is alive.
  defp error_detail("snapshot_unavailable", _message),
    do:
      "The fleet view could not be built, so there is nothing to show. " <>
        "This does not report on the Orchestrator itself, which may still be running."

  defp error_detail(_code, _message),
    do: "No fleet data. The reported fault is shown below."

  defp banner_title(_blocking, 1), do: "1 Command needs you"
  defp banner_title(_blocking, open), do: "#{open} Commands need you"
end
