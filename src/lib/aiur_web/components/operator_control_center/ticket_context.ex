defmodule AiurWeb.OperatorControlCenter.TicketContext do
  @moduledoc false

  use Phoenix.Component

  alias Aiur.OpaqueIdentifier
  alias AiurWeb.BuildOrder.TicketContextPresenter
  alias AiurWeb.Markdown

  attr(:id, :string, required: true)
  attr(:context, :map, required: true)
  attr(:mode, :atom, default: :dialog)
  attr(:close_event, :any, default: nil)
  attr(:fallback_focus_id, :string, default: nil)
  attr(:focus_key, :string, default: nil)
  attr(:origin_id, :string, default: nil)
  slot(:extension)

  @spec ticket_context(map()) :: Phoenix.LiveView.Rendered.t()
  def ticket_context(assigns) do
    context = TicketContextPresenter.normalize_view(assigns.context)
    dialog? = assigns.mode == :dialog and valid_close_event?(assigns.close_event)
    close_event = if(dialog? and valid_close_event?(assigns.close_event), do: assigns.close_event)
    fallback_focus_id = safe_opaque(assigns.fallback_focus_id)
    focus_key = safe_opaque(assigns.focus_key)
    origin_id = safe_opaque(assigns.origin_id)

    assigns =
      assigns
      |> assign(:context, context)
      |> assign(:dialog?, dialog?)
      |> assign(:close_event, close_event)
      |> assign(:fallback_focus_id, fallback_focus_id)
      |> assign(:focus_key, focus_key)
      |> assign(:origin_id, origin_id)
      |> assign(:heading_id, "#{assigns.id}-title")
      |> assign(:capabilities, context.capabilities)
      |> assign(:progress_message, progress_message(context.progress))

    ~H"""
    <div :if={@dialog?} class="modal-backdrop ticket-context-backdrop">
      <section
        id={@id}
        class="modal-panel ticket-context-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={@heading_id}
        phx-hook="TicketContextDialog"
        data-close-event={@close_event}
        data-focus-fallback-id={@fallback_focus_id}
        data-focus-key={@focus_key}
        data-origin-id={@origin_id}
      >
        <.context_content
          context={@context}
          capabilities={@capabilities}
          heading_id={@heading_id}
          close_event={@close_event}
          progress_message={@progress_message}
          extension={@extension}
        />
      </section>
    </div>

    <section :if={!@dialog?} id={@id} class="section-card ticket-context-region" role="region" aria-labelledby={@heading_id}>
      <.context_content
        context={@context}
        capabilities={@capabilities}
        heading_id={@heading_id}
        close_event={nil}
        progress_message={@progress_message}
        extension={@extension}
      />
    </section>
    """
  end

  attr(:context, :map, required: true)
  attr(:capabilities, :list, required: true)
  attr(:heading_id, :string, required: true)
  attr(:close_event, :any, default: nil)
  attr(:progress_message, :string, required: true)
  attr(:extension, :list, default: [])

  defp context_content(assigns) do
    ~H"""
    <header class="modal-header ticket-context-header">
      <div class="ticket-context-heading">
        <p class="section-eyebrow">Ticket context</p>
        <p class="ticket-context-repository mono">{@context.repository}</p>
        <div class="ticket-context-nav">
          <span :if={@context.identifier} class="ticket-context-id mono">#{@context.identifier}</span>
          <h2
            id={@heading_id}
            tabindex="-1"
            data-dialog-heading
            data-ticket-context-focus="heading"
            class="ticket-context-title"
          >{@context.title}</h2>
        </div>
      </div>
      <button
        :if={@close_event}
        type="button"
        class="ticket-context-close"
        phx-click={@close_event}
        data-ticket-context-focus="close"
        aria-label="Close ticket context"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 18 18 6M6 6l12 12"/></svg>
      </button>
    </header>

    <div class="ticket-context-body">
      <p class="ticket-context-status">Configured review policy {Aiur.ReviewPolicy.describe(Aiur.ReviewPolicy.current(@context.identifier))}</p>
      <div :if={available_capabilities(@capabilities) != []} class="ticket-context-ctas">
        <a
          :for={capability <- available_capabilities(@capabilities)}
          class="aiur-button aiur-button--dashboard btn sm ticket-context-cta"
          href={capability.href}
          target={if(capability.external?, do: "_blank")}
          rel={if(capability.external?, do: "noopener noreferrer")}
          data-ticket-context-focus={capability_focus_key(capability)}
        >{if @context.description_truncated? and (capability.kind == :document or (capability.kind == :github and capability.variant == :issue)), do: "Full document", else: cta_label(capability)}<span :if={capability.external?} aria-hidden="true"> ↗</span></a>
      </div>

      <section :if={@context.description} class="ticket-context-description" aria-labelledby={"#{@heading_id}-description"}>
        <h3 id={"#{@heading_id}-description"}>Description</h3>
        <p :if={@context.description_truncated?} class="ticket-context-status">Description truncated to a preview.</p>
        <div class="ticket-context-markdown">{Markdown.render(@context.description)}</div>
      </section>

      <section
        :if={dependencies?(@context.dependencies)}
        class="ticket-context-dependencies"
        aria-labelledby={"#{@heading_id}-dependencies"}
      >
        <h3 id={"#{@heading_id}-dependencies"}>Dependencies</h3>
        <%!-- Follow-up (#1270): tags are non-clickable — the OCC ticket-context data path does
        not yet carry linked-ticket tokens. Mirror the prototype's openTicketModal goto wiring
        once the build-order graph is plumbed to this component. --%>
        <div :if={@context.dependencies.blocked_by != []} class="ticket-context-dep-group">
          <span class="ticket-context-dep-label">Blocked by</span>
          <span :for={dep <- @context.dependencies.blocked_by} class="ticket-context-dep-tag">#{dep.identifier}<span :if={dep.title}> · {dep.title}</span></span>
        </div>
        <div :if={@context.dependencies.blocking != []} class="ticket-context-dep-group">
          <span class="ticket-context-dep-label">Blocking</span>
          <span :for={dep <- @context.dependencies.blocking} class="ticket-context-dep-tag">#{dep.identifier}<span :if={dep.title}> · {dep.title}</span></span>
        </div>
      </section>

      <div :if={@extension != []} class="ticket-context-extension">{render_slot(@extension)}</div>

      <div class="ticket-context-grid">
        <section class="detail-block" aria-labelledby={"#{@heading_id}-facts"}>
          <h3 id={"#{@heading_id}-facts"}>Ticket facts</h3>
          <dl class="metadata-list ticket-context-metadata">
            <div><dt>State</dt><dd>{lifecycle_label(@context.lifecycle)}</dd></div>
            <div><dt>Progress</dt><dd>{@progress_message}</dd></div>
            <div><dt>Last activity</dt><dd><.timestamp value={last_activity_at(@context)} /></dd></div>
            <div><dt>Dependencies</dt><dd>{dependency_count(@context.dependencies)}</dd></div>
          </dl>
        </section>

        <section class="detail-block" aria-labelledby={"#{@heading_id}-activity"}>
          <h3 id={"#{@heading_id}-activity"}>Progress</h3>
          <p class="ticket-context-progress">{@progress_message}</p>
          <meter :if={is_integer(@context.progress.percent)} min="0" max="100" value={@context.progress.percent}>{@context.progress.percent}%</meter>
        </section>
      </div>

      <section class="ticket-context-logs-section" aria-labelledby={"#{@heading_id}-logs"}>
        <header class="section-header compact">
          <div>
            <p class="section-eyebrow">Unified activity</p>
            <h3 id={"#{@heading_id}-logs"}>Logs</h3>
          </div>
        </header>
        <p :if={@context.logs.entries == [] and not progress_entry?(@context.progress)} class="empty-state compact">No safe Log entries are available.</p>
        <p :if={@context.logs.truncated?} class="ticket-context-status" role="status">Logs are truncated to the newest safe entries.</p>
        <div :if={@context.logs.entries != [] or progress_entry?(@context.progress)} class="ticket-context-logs-wrap">
          <table id={"#{@heading_id}-logs-table"} class="ticket-context-logs" phx-hook="SortableTable" data-sort-table="ticket-logs">
            <thead><tr><th data-sort-key="activity">Activity</th><th data-sort-key="detail">Detail</th><th data-sort-key="when">When</th></tr></thead>
            <tbody>
              <tr :if={progress_entry?(@context.progress)} class="ticket-context-progress-row" data-sort-id="progress-update">
                <td data-sort-value="Progress update"><strong>Progress update</strong></td>
                <td data-sort-value={progress_entry_text(@context.progress)}>{progress_entry_text(@context.progress)}</td>
                <td data-sort-value={timestamp_sort_value(progress_entry_at(@context.progress))}><.timestamp value={progress_entry_at(@context.progress)} /></td>
              </tr>
              <tr :for={entry <- @context.logs.entries} data-sort-id={log_sort_id(entry)}>
                <td data-sort-value={entry.label}>
                  <details>
                    <summary><strong>{entry.label}</strong></summary>
                    <dl>
                      <div><dt>Event</dt><dd>{state_label(entry.kind)}</dd></div>
                      <div><dt>Source</dt><dd>{state_label(entry.source)}</dd></div>
                      <div><dt>Observed</dt><dd><.timestamp value={entry.observed_at} /></dd></div>
                    </dl>
                  </details>
                </td>
                <td data-sort-value={activity_detail(entry)}>{activity_detail(entry)}</td>
                <td data-sort-value={timestamp_sort_value(entry.occurred_at || entry.observed_at)}><.timestamp value={entry.occurred_at || entry.observed_at} /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <nav
        :if={unavailable_capabilities(@capabilities) != []}
        class="ticket-context-capabilities"
        aria-label="Unavailable ticket destinations"
      >
        <h3>Unavailable destinations</h3>
        <div class="link-list">
          <div :for={capability <- unavailable_capabilities(@capabilities)} class="ticket-context-capability">
            <span class="link-pill unavailable" aria-disabled="true">{capability.label}</span>
            <p class="ticket-context-capability-reason">{capability.reason}</p>
          </div>
        </div>
      </nav>
    </div>
    """
  end

  attr(:value, :any, default: nil)

  defp timestamp(assigns) do
    ~H"""
    <time :if={is_struct(@value, DateTime)} datetime={DateTime.to_iso8601(@value)}>{relative(@value)}</time>
    <span :if={!is_struct(@value, DateTime)}>Unknown</span>
    """
  end

  defp relative(%DateTime{} = value) do
    diff = DateTime.diff(DateTime.utc_now(), value, :second)

    cond do
      diff <= 60 -> "just now"
      diff < 3_600 -> "#{div(diff, 60)}m ago"
      diff < 86_400 -> "#{div(diff, 3_600)}h ago"
      true -> "#{div(diff, 86_400)}d ago"
    end
  end

  defp available_capabilities(capabilities), do: Enum.filter(capabilities, & &1.available?)
  defp unavailable_capabilities(capabilities), do: Enum.reject(capabilities, & &1.available?)

  defp cta_label(%{kind: :github, variant: :pull_request}), do: "Open pull request"
  defp cta_label(%{kind: :github}), do: "Open in GitHub"
  defp cta_label(%{kind: :document}), do: "Open planning doc"
  defp cta_label(%{kind: :chat}), do: "Read chat"
  defp cta_label(%{kind: :commands}), do: "View command"
  defp cta_label(capability), do: capability.label

  defp dependencies?(%{blocked_by: blocked_by, blocking: blocking}),
    do: blocked_by != [] or blocking != []

  defp dependencies?(_dependencies), do: false

  defp progress_message(%{status: :known, percent: percent, source: source}) when is_integer(percent),
    do: "#{percent}% · #{state_label(source)}"

  defp progress_message(_progress), do: "Progress is unknown."

  defp progress_entry?(%{status: :known, percent: percent}) when is_integer(percent) and percent in 0..100, do: true
  defp progress_entry?(_progress), do: false

  defp progress_entry_text(%{percent: percent}) when is_integer(percent) and percent in 0..100,
    do: "#{percent}% complete"

  defp progress_entry_text(_progress), do: "Progress updated"

  defp progress_entry_at(%{occurred_at: %DateTime{} = at}), do: at
  defp progress_entry_at(%{observed_at: %DateTime{} = at}), do: at
  defp progress_entry_at(_progress), do: nil

  defp timestamp_sort_value(%DateTime{} = value), do: DateTime.to_iso8601(value)
  defp timestamp_sort_value(value) when is_binary(value), do: value
  defp timestamp_sort_value(_value), do: ""

  defp log_sort_id(%{event_id: event_id}) when is_integer(event_id) and event_id > 0,
    do: "event-#{event_id}"

  defp log_sort_id(entry) do
    [entry.label, entry.occurred_at, entry.observed_at, activity_detail(entry)]
    |> :erlang.phash2()
    |> then(&"legacy-#{&1}")
  end

  defp activity_detail(%{details: %{percent: percent}}), do: "#{percent}% complete"

  defp activity_detail(%{details: %{severity: severity, needs_attention: true}}),
    do: "#{state_label(severity)} · needs attention"

  defp activity_detail(%{details: %{severity: severity}}), do: state_label(severity)
  defp activity_detail(%{kind: kind}), do: state_label(kind)

  defp last_activity_at(%{logs: %{entries: [entry | _]}}), do: entry.occurred_at || entry.observed_at
  defp last_activity_at(%{progress: progress}), do: progress.occurred_at || progress.observed_at
  defp last_activity_at(_context), do: nil

  defp dependency_count(%{blocked_by: blocked_by, blocking: blocking}) do
    count = length(blocked_by) + length(blocking)
    if count == 1, do: "1 linked ticket", else: "#{count} linked tickets"
  end

  defp dependency_count(_dependencies), do: "0 linked tickets"

  defp lifecycle_label(%{state: state, reason: reason}), do: "#{state_label(state)} — #{state_label(reason)}"
  defp lifecycle_label(_lifecycle), do: "Unknown"
  defp state_label(nil), do: "Unknown"
  defp state_label(value), do: value |> to_string() |> String.replace("_", " ") |> String.capitalize()

  defp capability_focus_key(capability) do
    variant = Map.get(capability, :variant) || :default
    "capability-#{Map.get(capability, :kind)}-#{variant}"
  end

  defp valid_close_event?(value) when is_binary(value), do: Regex.match?(~r/^[a-z][a-z0-9-]{0,63}$/, value)
  defp valid_close_event?(_value), do: false
  defp safe_opaque(value), do: OpaqueIdentifier.normalize(value)
end
