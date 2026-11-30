defmodule AiurWeb.OperatorControlCenter.DecisionRevisionAction do
  @moduledoc false

  use Phoenix.Component

  import AiurWeb.Components.VoiceInput, only: [voice_input: 1]

  alias Aiur.Commands.Answering
  alias AiurWeb.OperatorControlCenter.DecisionQuestionsForm

  attr(:decision, :map, required: true)
  attr(:state, :map, default: %{})
  attr(:writable, :boolean, required: true)
  attr(:voice_capabilities, :map, default: %{})
  attr(:live_connected, :boolean, default: true)

  @spec decision_revision_action(map()) :: Phoenix.LiveView.Rendered.t()
  def decision_revision_action(assigns) do
    decision =
      Map.merge(
        %{
          answer: nil,
          original_answer: nil,
          active_action_id: nil,
          revision_sequence: 0,
          revisions: [],
          revision_follow_ups: %{}
        },
        assigns.decision
      )

    form = Map.get(assigns.state, :revision_form, %{})

    assigns =
      assigns
      |> assign(:decision, decision)
      |> assign(
        form: form,
        choice: Map.get(form, "choice") || default_choice(decision),
        error: Map.get(assigns.state, :revision_error),
        notice: Map.get(assigns.state, :revision_notice),
        follow_up_error: Map.get(assigns.state, :follow_up_error),
        follow_up_notice: Map.get(assigns.state, :follow_up_notice),
        follow_up_detail: Map.get(assigns.state, :follow_up_detail, ""),
        pending_follow_up: pending_follow_up(decision),
        confirmation_required?: confirmation_required?(decision)
      )

    ~H"""
    <section :if={@decision.answer} class="decision-revision" aria-labelledby={"decision-revision-title-#{@decision.decision_id}"}>
      <header class="decision-action-header">
        <div>
          <h4 id={"decision-revision-title-#{@decision.decision_id}"}>Send correction</h4>
        </div>
        <span class="aiur-chip aiur-chip--super">Revision {@decision.revision_sequence}</span>
      </header>

      <p class="decision-revision-caution">
        Revising sets new direction — it does not undo what already happened.
      </p>

      <div :if={@decision.revisions != []} class="decision-revision-list">
        <article class="decision-revision-entry original">
          <div>
            <span class="decision-answer-label">Original answer · preserved</span>
            <strong>{answer_label(@decision.original_answer, @decision)}</strong>
          </div>
          <span class="aiur-chip aiur-chip--attention">Superseded</span>
        </article>
        <article :for={revision <- @decision.revisions} class="decision-revision-entry">
          <div>
            <span class="decision-answer-label">Revision {revision.sequence}</span>
            <strong>{answer_label(revision.answer, @decision)}</strong>
            <p>{revision.reason}</p>
          </div>
          <span class={revision_result_chip(revision, @decision.revision_sequence)}>
            {revision_result_label(revision, @decision.revision_sequence)}
          </span>
        </article>
      </div>

      <p :if={@error} class="decision-action-message error" role="alert">{@error}</p>
      <p :if={@notice} class="decision-action-message success" role="status">{@notice}</p>
      <p :if={@follow_up_error} class="decision-action-message error" role="alert">{@follow_up_error}</p>
      <p :if={@follow_up_notice} class="decision-action-message success" role="status">{@follow_up_notice}</p>

      <form
        :if={@writable}
        id={"decision-revision-form-#{@decision.decision_id}"}
        class="decision-answer-form"
        phx-hook="VoiceInput"
        data-voice-select-custom="revision[choice]"
        data-voice-ready-copy="Dictation ready. Review the text, then send your correction."
        phx-change="decision-revision-change"
        phx-submit="revise-decision"
      >
        <input type="hidden" name="decision_id" value={@decision.decision_id} />

        <fieldset :if={@decision.options != []} class="decision-choice-list">
          <legend class="sr-only">Choose the revised answer</legend>
          <label
            :for={option <- @decision.options}
            class={["decision-choice", @choice == "option:#{option.id}" && "selected"]}
          >
            <input
              type="radio"
              name="revision[choice]"
              value={"option:#{option.id}"}
              checked={@choice == "option:#{option.id}"}
            />
            <span class="decision-choice-copy">
              <strong>{option.label}</strong>
              <small :if={present?(option.description)}>{option.description}</small>
            </span>
          </label>

          <label class={["decision-choice", "custom", @choice == "custom" && "selected"]}>
            <input type="radio" name="revision[choice]" value="custom" checked={@choice == "custom"} />
            <span class="decision-choice-copy">
              <strong>Custom response</strong>
              <small>Replace the current direction with free text.</small>
            </span>
          </label>
        </fieldset>

        <input :if={@decision.options == []} type="hidden" name="revision[choice]" value="custom" />

        <label :if={@choice == "custom"} class="decision-action-field">
          <span>Revised response</span>
          <textarea name="revision[custom_response]" data-voice-input rows="4" maxlength="4000" required>{Map.get(@form, "custom_response", "")}</textarea>
        </label>

        <.voice_input
          :if={@live_connected}
          id={"decision-revision-voice-#{@decision.decision_id}"}
          capabilities={Map.put(@voice_capabilities, "voice.conversation", %{state: :unavailable, reason: :command_revision})}
          legacy_conversation={false} converse={false}
          surface="command_revision"
          target={%{kind: "command", decision_id: @decision.decision_id, expected_version: @decision.version}}
          status_copy="Choose Dictate to speak a revised response. Review the text, then send your correction."
        />

        <label class="decision-action-field">
          <span>Reason for revision</span>
          <textarea name="revision[reason]" rows="3" maxlength="4000" required>{Map.get(@form, "reason", "")}</textarea>
        </label>

        <label :if={@confirmation_required?} class="decision-confirmation">
          <input
            type="checkbox"
            name="revision[confirmed]"
            value="true"
            checked={Map.get(@form, "confirmed") == "true"}
          />
          <span>I understand this revised Command is irreversible or destructive.</span>
        </label>

        <footer class="decision-action-footer">
          <span>Targets action {@decision.active_action_id} · sequence {@decision.revision_sequence}</span>
          <button class="aiur-button aiur-button--dashboard btn" type="submit" data-voice-send={@live_connected} phx-disable-with="Recording…">Send correction</button>
        </footer>
      </form>

      <div :if={@pending_follow_up} class="decision-follow-up">
        <div>
          <span class="decision-answer-label">Executor follow-up required</span>
          <strong>Target no longer active</strong>
          <p>{@pending_follow_up.question}</p>
        </div>
        <form :if={@writable} phx-submit="handle-revision-follow-up" class="decision-answer-form">
          <input type="hidden" name="decision_id" value={@decision.decision_id} />
          <input type="hidden" name="action_id" value={@pending_follow_up.action_id} />
          <label class="decision-action-field">
            <span>How was this follow-up handled?</span>
            <textarea name="follow_up[detail]" rows="2" maxlength="4000" required>{@follow_up_detail}</textarea>
          </label>
          <button class="aiur-button aiur-button--dashboard aiur-button--danger btn danger" type="submit" phx-disable-with="Recording…">Mark follow-up handled</button>
        </form>
      </div>
    </section>
    """
  end

  defp default_choice(%{answer: %{selected_option_id: option_id}}) when is_binary(option_id),
    do: "option:#{option_id}"

  defp default_choice(%{answer: %{custom_response: response}}) when is_binary(response), do: "custom"
  defp default_choice(%{options: []}), do: "custom"
  defp default_choice(decision), do: "option:#{decision.options |> List.first() |> Map.fetch!(:id)}"

  defp answer_label(answer, decision) do
    case DecisionQuestionsForm.questions(decision) do
      [] ->
        legacy_answer_label(answer, decision.options)

      questions ->
        case Answering.decode_question_answers(questions, answer) do
          {:ok, answers} -> Answering.render_question_answers(questions, answers)
          {:error, _reason} -> "Answer unavailable"
        end
    end
  end

  defp legacy_answer_label(%{selected_option_id: option_id}, options) when is_binary(option_id) do
    case Enum.find(options, &(&1.id == option_id)) do
      nil -> "Option #{option_id}"
      option -> option.label
    end
  end

  defp legacy_answer_label(%{custom_response: response}, _options), do: response
  defp legacy_answer_label(_answer, _options), do: "Unavailable"

  defp pending_follow_up(decision) do
    decision.revision_follow_ups
    |> Map.values()
    |> Enum.find(&is_nil(&1.handled_at))
  end

  defp revision_result_label(revision, current_sequence) when revision.sequence < current_sequence,
    do: "Superseded"

  defp revision_result_label(revision, _current_sequence) do
    revision.result |> to_string() |> String.replace("_", " ") |> String.capitalize()
  end

  defp revision_result_chip(revision, current_sequence) when revision.sequence < current_sequence,
    do: "aiur-chip aiur-chip--attention"

  defp revision_result_chip(%{result: :no_longer_applicable}, _current_sequence), do: "aiur-chip aiur-chip--blocking"
  defp revision_result_chip(%{result: :dispatched}, _current_sequence), do: "aiur-chip aiur-chip--good"
  defp revision_result_chip(_revision, _current_sequence), do: "aiur-chip aiur-chip--super"

  defp confirmation_required?(decision) do
    Map.get(decision, :reversibility) == :irreversible or Map.get(decision, :kind) == "destructive_op"
  end

  defp present?(value), do: is_binary(value) and String.trim(value) != ""
end
