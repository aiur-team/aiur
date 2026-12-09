defmodule Aiur.Orchestrator.ReworkTakeover do
  @moduledoc false

  require Logger

  alias Aiur.Executor.TakeoverAlert.Store
  alias Aiur.Orchestrator.{OverrideRecovery, ReworkGate, State}

  @doc false
  @spec dispatch(State.t(), Aiur.Issue.t(), map() | nil, map(), String.t(), keyword()) :: State.t()
  def dispatch(%State{} = state, issue, entry, pr, head_sha, opts \\ []) do
    case pr_head_ref(pr) do
      ref when is_binary(ref) and ref != "" ->
        admit_and_dispatch(state, issue, entry, pr, ref, head_sha, opts)

      _missing_ref ->
        alert_and_log(state, issue, head_sha, :pr_head_ref_missing, opts)
    end
  end

  defp admit_and_dispatch(state, issue, entry, pr, head_ref, head_sha, opts) do
    admission = Keyword.get(opts, :admission_fun, &OverrideRecovery.admission/3)

    case admission.(state, issue, entry) do
      :ok -> claim_and_dispatch(state, issue, entry, pr, head_ref, head_sha, opts)
      {:error, reason} -> alert_and_log(state, issue, head_sha, {:admission, reason}, opts)
    end
  end

  defp claim_and_dispatch(state, issue, entry, pr, head_ref, head_sha, opts) do
    store = Keyword.get(opts, :store, Store)

    case Store.claim_fixer_takeover(to_string(issue.identifier), head_sha, store) do
      :claimed -> replace_ticket(state, issue, entry, pr, head_ref, head_sha, opts)
      :already_claimed -> already_dispatched(state, issue, head_sha)
      {:error, reason} -> alert_and_log(state, issue, head_sha, {:claim_persist, reason}, opts)
    end
  end

  defp replace_ticket(state, issue, entry, pr, head_ref, head_sha, opts) do
    replace_opts = replacement_options(opts, head_sha)
    replace = Keyword.get(opts, :replace_fun, &OverrideRecovery.replace/5)
    {result, next} = replace.(state, %{issue | state: "rework"}, entry, %{head_ref: head_ref, number: Map.get(pr, "number")}, replace_opts)

    if match?({:ok, _}, result), do: next, else: alert_and_log(next, issue, head_sha, result, opts)
  end

  defp pr_head_ref(%{head_ref: ref}) when is_binary(ref), do: ref
  defp pr_head_ref(%{"head" => %{"ref" => ref}}) when is_binary(ref), do: ref
  defp pr_head_ref(%{head: %{ref: ref}}) when is_binary(ref), do: ref
  defp pr_head_ref(_pr), do: nil

  defp replacement_options(opts, head_sha) do
    replace_opts =
      opts
      |> Keyword.delete(:store)
      |> Keyword.delete(:dispatch_fun)
      |> Keyword.delete(:replace_fun)
      |> Keyword.delete(:admission_fun)
      |> Keyword.merge(prior_work: true, fresh_session: true, rework_head_sha: head_sha)

    case Keyword.get(opts, :dispatch_fun) do
      fun when is_function(fun, 3) ->
        Keyword.put(replace_opts, :dispatch_fun, fn current, issue -> fun.(current, issue, replace_opts) end)

      fun when is_function(fun, 2) ->
        Keyword.put(replace_opts, :dispatch_fun, fun)

      _ ->
        replace_opts
    end
  end

  defp already_dispatched(state, issue, head_sha) do
    Logger.info("Automatic fixer takeover already dispatched for #{State.issue_context(issue)} head=#{String.slice(head_sha, 0, 7)}")
    state
  end

  defp log_declined(issue, reason, state) do
    Logger.warning("Automatic fixer takeover dispatch failed for #{State.issue_context(issue)}: #{inspect(reason)}")
    state
  end

  defp alert_and_log(state, issue, head_sha, reason, opts) do
    issue_id = issue.id || issue.identifier

    state =
      case ReworkGate.verify_rework_attempt(state, to_string(issue_id), head_sha, Keyword.take(opts, [:emit_alert_fun])) do
        {:skip, _reason, alerted_state} -> alerted_state
        {:ok, unchanged} -> unchanged
      end

    log_declined(issue, reason, state)
  end
end
