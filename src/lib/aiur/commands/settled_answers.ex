defmodule Aiur.Commands.SettledAnswers do
  @moduledoc """
  Finds a settled answer outside the Command store before a worker's Command is raised:
  registered repository decision files, then answer comments on the ticket and its PR.
  `Aiur.DecisionStore.CreatorOverlap` covers the store itself. Any read failure
  counts as "not settled", so a question is never lost.
  """

  require Logger

  alias Aiur.{CodeHost, Config, DecisionStore, Tracker}
  alias Aiur.Commands.SettledAnswers.{Comments, Files}
  alias Aiur.Protocol.MapAccess

  @sensitive_bases ~w(security external_publication spend)

  @type answer :: %{question: String.t(), answer: String.t(), source: String.t(), answered_at: String.t() | nil}

  @spec find(map(), map(), Path.t() | nil, String.t() | nil, keyword()) :: answer() | nil
  def find(payload, issue, workspace, worker_host, opts \\ []) do
    question = MapAccess.get(payload, :question)

    if eligible?(payload) and is_binary(question) do
      request = %{question: normalize(question), payload: payload, issue: issue}
      from_files(request, workspace, worker_host, opts) || from_comments(request, opts)
    end
  rescue
    error ->
      Logger.warning("aiur_settled_answers phase=check_failed error=#{Exception.message(error)}")
      nil
  catch
    :exit, _reason -> nil
  end

  @doc "Case, spacing, markdown emphasis, polite prefixes and end punctuation do not change a question."
  @spec normalize(String.t()) :: String.t()
  def normalize(question) do
    question
    |> String.downcase()
    |> String.replace(~r/[`*_]+/u, "")
    |> String.replace(~r/\s+/u, " ")
    |> String.trim()
    |> String.replace(~r/^(?:(?:could you|can you|please) confirm whether |please )/u, "")
    |> String.trim_trailing("?")
    |> String.trim_trailing(".")
    |> String.trim()
  end

  # Sensitive, irreversible and multi-question asks keep their own answer paths.
  defp eligible?(payload) do
    context = MapAccess.get(payload, :context)
    basis = if is_map(context), do: MapAccess.get(context, :authority_basis)

    MapAccess.get(payload, :reversibility) in [nil, "reversible"] and basis not in @sensitive_bases and
      MapAccess.get(payload, :questions) in [nil, []]
  end

  # A remote worker's checkout is not readable from the daemon.
  defp from_files(_request, workspace, worker_host, _opts) when not is_binary(workspace) or is_binary(worker_host), do: nil

  defp from_files(request, workspace, _worker_host, opts) do
    patterns = Keyword.get_lazy(opts, :decision_files, fn -> Config.settings!().decisions.decision_files end)
    Files.find(request, workspace, patterns)
  end

  defp from_comments(%{issue: %{identifier: identifier}} = request, opts) when is_binary(identifier) do
    fetch = Keyword.get(opts, :fetch_comments, &Tracker.fetch_classified_issue_comments/1)
    fetch_pr = Keyword.get(opts, :fetch_pull_request, &CodeHost.fetch_open_pull_request_for_branch/1)

    decisions = Keyword.get(opts, :decisions, &DecisionStore.list/0)
    find = &Comments.find(request, fetch.(&1), decisions)

    find.(identifier) || pull_request_comments(find, fetch_pr.(identifier))
  end

  defp from_comments(_request, _opts), do: nil

  defp pull_request_comments(find, {:ok, %{} = pull_request}) do
    case MapAccess.get(pull_request, :number) do
      nil -> nil
      number -> find.(to_string(number))
    end
  end

  defp pull_request_comments(_find, _result), do: nil
end
