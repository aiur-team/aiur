defmodule Aiur.Commands.EventData do
  @moduledoc "Closed, bounded data for additive Command facts outside the v1 request snapshot."

  alias Aiur.Commands.CorrectiveFacts
  alias Aiur.Commands.ExecutorDelivery
  alias Aiur.Commands.OverrideMerge
  alias Aiur.Commands.RequestContent
  alias Aiur.Commands.Routing.FactData
  alias Aiur.Commands.Tags
  alias Aiur.DecisionEvent.Validation

  @routing_types FactData.types()
  @corrective_types CorrectiveFacts.types()

  @spec fact_types() :: [atom()]
  def fact_types,
    do:
      [
        :request_attributed,
        :native_released,
        :requester_notified,
        :default_applied,
        :override_implemented,
        :override_worker_handoff,
        :override_merge_settled,
        :override_resume_state,
        :override_prompt_delivered
      ] ++
        @routing_types ++ @corrective_types

  @spec normalize(atom(), term()) :: {:ok, map()} | {:error, term()}
  def normalize(:request_attributed, raw) when is_map(raw) do
    with {:ok, requester} <- normalize_requester(Validation.get(raw, :requester)),
         {:ok, origin} <- enum(Validation.get(raw, :origin), [:emit_event, :attention, :native_question, :executor_cli, :supervisor_api, :overlap_review], :origin, true),
         {:ok, native} <- normalize_native(Validation.get(raw, :native)),
         {:ok, questions} <- questions(Validation.get(raw, :questions)),
         {:ok, short_label} <- Validation.bounded_optional(Validation.get(raw, :short_label), 40, :short_label),
         {:ok, tags} <- Tags.normalize(Validation.get(raw, :tags)) do
      {:ok, %{requester: requester, origin: origin, native: native, questions: questions, short_label: short_label, tags: tags}}
    end
  end

  def normalize(:native_released, raw) when is_map(raw) do
    with {:ok, ref} <- Validation.map_required_string(raw, :native_ref, 256),
         {:ok, reason} <- enum(Validation.get(raw, :reason), [:idle_timeout, :pause, :interrupt, :turn_ended, :session_gone, :not_holdable], :reason),
         {:ok, at} <- release_timestamp(Validation.get(raw, :at)) do
      {:ok, %{native_ref: ref, reason: reason, at: at}}
    end
  end

  def normalize(:default_applied, raw) when is_map(raw) do
    with {:ok, option_id} <- Validation.bounded_required(Validation.get(raw, :option_id), 128, :option_id),
         {:ok, at} <- release_timestamp(Validation.get(raw, :at)),
         {:ok, parsed, _offset} <- DateTime.from_iso8601(at) do
      {:ok, %{option_id: option_id, at: parsed}}
    end
  end

  def normalize(:override_resume_state, raw) when is_map(raw) do
    with {:ok, action_id} <- Validation.map_required_string(raw, :action_id, 256),
         {:ok, route} <- enum(Validation.get(raw, :route), [:resume_pending, :capacity_wait, :replacement], :route),
         {:ok, reason} <-
           enum(
             Validation.get(raw, :reason),
             [:capacity, :claim_pending, :operator_pause, :eligible, :resume_failed, :workspace_missing, :worker_unrecoverable, :branch_missing, :pr_closed, :replacement_failed],
             :reason
           ),
         attempts when is_integer(attempts) and attempts >= 0 <- Validation.get(raw, :attempts) || 0,
         {:ok, read} <- recovery_read(raw) do
      {:ok, Map.merge(%{action_id: action_id, route: route, reason: reason, attempts: attempts}, read)}
    else
      {:error, _} = error -> error
      _ -> {:error, {:attempts, :invalid}}
    end
  end

  def normalize(:override_prompt_delivered, raw) when is_map(raw) do
    with {:ok, action_id} <- Validation.map_required_string(raw, :action_id, 256),
         {:ok, at} <- release_timestamp(Validation.get(raw, :at)) do
      {:ok, parsed, _} = DateTime.from_iso8601(at)
      {:ok, %{action_id: action_id, at: parsed}}
    end
  end

  def normalize(:override_merge_settled, raw) when is_map(raw), do: OverrideMerge.normalize(raw)

  def normalize(type, raw) when type in [:override_implemented, :override_worker_handoff] and is_map(raw) do
    with {:ok, action_id} <- Validation.map_required_string(raw, :action_id, 256),
         {:ok, head_sha} <- Validation.map_required_string(raw, :head_sha, 128),
         {:ok, timestamp} <- release_timestamp(Validation.get(raw, :at)),
         {:ok, at, _offset} <- DateTime.from_iso8601(timestamp),
         pr_number when is_integer(pr_number) and pr_number > 0 <- Validation.get(raw, :pr_number) do
      {:ok, %{action_id: action_id, head_sha: head_sha, at: at, pr_number: pr_number}}
    else
      {:error, _reason} = error -> error
      _invalid -> {:error, {:override_implemented, :invalid}}
    end
  end

  def normalize(type, raw) when type in @corrective_types and is_map(raw), do: CorrectiveFacts.normalize(type, raw)

  def normalize(:requester_notified, raw) when is_map(raw), do: ExecutorDelivery.normalize(raw)

  def normalize(type, raw) when type in @routing_types and is_map(raw), do: FactData.normalize(type, raw)

  def normalize(_type, _raw), do: {:error, {:event_data, :invalid}}

  @spec to_json_safe(atom(), map()) :: map()
  def to_json_safe(type, data) when type in @corrective_types, do: Aiur.JSONSafe.normalize(data)
  def to_json_safe(type, data) when type in [:override_resume_state, :override_prompt_delivered], do: Aiur.JSONSafe.normalize(data)
  def to_json_safe(:override_merge_settled, data), do: Aiur.JSONSafe.normalize(data)
  def to_json_safe(type, data) when type in [:override_implemented, :override_worker_handoff], do: Aiur.JSONSafe.normalize(data)
  def to_json_safe(:requester_notified, data), do: Aiur.JSONSafe.normalize(data)
  def to_json_safe(type, data) when type in @routing_types, do: Aiur.JSONSafe.normalize(data)
  def to_json_safe(:native_released, data), do: json_safe(data)
  def to_json_safe(:default_applied, data), do: Aiur.JSONSafe.normalize(data)
  def to_json_safe(:request_attributed, data), do: json_safe(data)

  defp recovery_read(raw) do
    case {Validation.get(raw, :read_attempts), Validation.get(raw, :read_retry_at)} do
      {nil, nil} ->
        {:ok, %{}}

      {attempts, retry_at} when is_integer(attempts) and attempts >= 0 and (is_nil(retry_at) or (is_integer(retry_at) and retry_at >= 0)) ->
        {:ok, %{read_attempts: attempts, read_retry_at: retry_at}}

      _ ->
        {:error, {:recovery_read, :invalid}}
    end
  end

  defp release_timestamp(%DateTime{} = at), do: {:ok, DateTime.to_iso8601(at)}

  defp release_timestamp(at) when is_binary(at) do
    case DateTime.from_iso8601(at) do
      {:ok, parsed, _offset} -> {:ok, DateTime.to_iso8601(parsed)}
      _invalid -> {:error, {:at, :invalid_timestamp}}
    end
  end

  defp release_timestamp(_invalid), do: {:error, {:at, :invalid_timestamp}}

  defp normalize_requester(nil), do: {:ok, nil}

  defp normalize_requester(raw) when is_map(raw) do
    with {:ok, kind} <- enum(Validation.get(raw, :kind), [:worker, :executor], :requester_kind),
         {:ok, strings} <- strings(raw, [:ticket, :session_ref, :executor_id, :harness]) do
      {:ok, Map.put(strings, :kind, kind)}
    end
  end

  defp normalize_requester(_raw), do: {:error, {:requester, :invalid_type}}

  defp normalize_native(nil), do: {:ok, nil}

  defp normalize_native(raw) when is_map(raw) do
    with {:ok, harness} <- enum(Validation.get(raw, :harness), [:codex, :claude], :native_harness),
         {:ok, native_ref} <- Validation.map_required_string(raw, :native_ref, 256),
         {:ok, strings} <- strings(raw, [:call_id, :turn_id]),
         {:ok, question_ids} <- question_ids(Validation.get(raw, :question_ids)),
         {:ok, hold} <- enum(Validation.get(raw, :hold), [:in_band, :deferred, :released], :hold) do
      {:ok, Map.merge(strings, %{harness: harness, native_ref: native_ref, question_ids: question_ids, hold: hold})}
    end
  end

  defp normalize_native(_raw), do: {:error, {:native, :invalid_type}}

  defp strings(raw, keys) do
    Enum.reduce_while(keys, {:ok, %{}}, fn key, {:ok, acc} ->
      case Validation.bounded_optional(Validation.get(raw, key), 256, key) do
        {:ok, value} -> {:cont, {:ok, Map.put(acc, key, value)}}
        error -> {:halt, error}
      end
    end)
  end

  defp enum(value, allowed, field, optional \\ false) do
    cond do
      is_nil(value) and optional -> {:ok, nil}
      value in allowed -> {:ok, value}
      is_binary(value) -> enum(Enum.find(allowed, &(Atom.to_string(&1) == value)), allowed, field)
      true -> {:error, {field, :invalid_enum}}
    end
  end

  defp question_ids(nil), do: {:ok, []}

  defp question_ids(raw) when is_list(raw) do
    Enum.reduce_while(raw, {:ok, []}, fn value, {:ok, acc} ->
      case Validation.bounded_required(value, 256, :question_id) do
        {:ok, id} -> {:cont, {:ok, acc ++ [id]}}
        error -> {:halt, error}
      end
    end)
  end

  defp question_ids(_raw), do: {:error, {:question_ids, :invalid_type}}

  # Preserve pre-v2 attribution facts on replay; new questions have a question_id.
  defp questions(nil), do: {:ok, []}

  defp questions(raw) when is_list(raw) do
    cond do
      raw == [] -> {:ok, []}
      not Enum.all?(raw, &is_map/1) -> {:error, {:questions, :invalid_type}}
      Enum.all?(raw, &(not is_nil(Validation.get(&1, :question_id)))) -> RequestContent.normalize_questions(raw)
      true -> {:ok, raw}
    end
  end

  defp questions(_raw), do: {:error, {:questions, :invalid_type}}

  defp json_safe(value) when is_map(value), do: Map.new(value, fn {key, item} -> {to_string(key), json_safe(item)} end)
  defp json_safe(value) when is_list(value), do: Enum.map(value, &json_safe/1)
  defp json_safe(value) when is_atom(value) and value not in [nil, true, false], do: Atom.to_string(value)
  defp json_safe(value), do: value
end
