defmodule Aiur.GitHub.StatusLabels do
  @moduledoc """
  Writes the Beads status of each open GitHub issue as one `status:*` label (#8626).

  `Aiur.GitHub.LifecycleStatus` reads a `status:*` label in preference to the
  legacy workflow labels. While both encodings exist, the `agent:*` state and
  hold labels stay the source: the status is derived from them, ignoring any
  `status:*` label already present, and the label set is corrected to exactly
  one matching `status:*` label. Closed issues and issues another workflow owns
  are left untouched.
  """

  require Logger

  alias Aiur.GitHub.{Client, IssuePayload, LabelNames}

  @server :aiur_status_label_sync
  @written ~w(open in_progress blocked deferred)
  @known ["closed" | @written]

  @doc "The registered name of the process that applies queued status label syncs."
  @spec server() :: atom()
  def server, do: @server

  @doc """
  Queues `issue_id` for a status label sync without any GitHub call.

  `Aiur.TicketLedger.StatusLabelSync` registers as `server/0` while
  `tracker.github.status_labels` is on; when it is not running this is a no-op.
  """
  @spec request_sync(String.t(), GenServer.server()) :: :ok
  def request_sync(issue_id, server \\ @server) when is_binary(issue_id), do: GenServer.cast(server, {:request, issue_id})

  @doc "The status labels Aiur writes."
  @spec labels() :: [String.t()]
  def labels, do: Enum.map(@written, &("status:" <> &1))

  @doc "Whether `label` is a Beads status label."
  @spec status_label?(term()) :: boolean()
  def status_label?(label) when is_binary(label) do
    case normalize(label) do
      "status:" <> status -> status in @known
      _ -> false
    end
  end

  def status_label?(_label), do: false

  @doc "Whether adding or removing `label` can change the derived status."
  @spec relevant?(String.t(), String.t()) :: boolean()
  def relevant?(label, prefix) do
    label = normalize(label)
    prefix = normalize(prefix)

    IssuePayload.extract_state_labels([label], prefix) != [] or String.starts_with?(label, LabelNames.executor_label_prefix(prefix)) or
      label in (["needs-triage", "human:todo"] ++ LabelNames.paused_labels(prefix) ++ LabelNames.parked_labels(prefix) ++ LabelNames.queued_labels(prefix))
  end

  @doc "The status derived from the workflow labels, or `nil` when Aiur must not write one."
  @spec derive(String.t() | nil, [String.t()], String.t()) :: String.t() | nil
  def derive("open", labels, prefix) do
    case IssuePayload.lifecycle_status("open", Enum.reject(labels, &status_label?/1), prefix) do
      {status, _category} when status in @written -> status
      _ -> nil
    end
  end

  def derive(_github_state, _labels, _prefix), do: nil

  @doc "The status labels to add and remove so the issue carries exactly the derived one."
  @spec plan(String.t() | nil, [String.t()], String.t()) :: {[String.t()], [String.t()]}
  def plan(github_state, labels, prefix) do
    case derive(github_state, labels, prefix) do
      nil ->
        {[], []}

      status ->
        target = "status:" <> status
        present = Enum.filter(labels, &status_label?/1)
        add = if Enum.any?(present, &(normalize(&1) == target)), do: [], else: [target]
        {add, Enum.reject(present, &(normalize(&1) == target))}
    end
  end

  @doc """
  Re-reads the issue and corrects its status label.

  Failures are logged and returned; callers treat them as non-fatal because the
  next lifecycle write or sync pass retries.
  """
  @spec sync(String.t(), String.t(), module()) :: :ok | {:error, term()}
  def sync(issue_number, prefix, client \\ Client) do
    with {:ok, issue, _outcome} <- client.fetch_issue_raw_conditional(issue_number, revalidate: true),
         {add, remove} = plan(issue["state"], label_names(issue), prefix),
         :ok <- each(add, &client.add_label(issue_number, &1)),
         :ok <- each(remove, &client.remove_label(issue_number, &1)) do
      :ok
    else
      {:error, reason} = error ->
        Logger.warning("Status label sync failed issue=#{issue_number}: #{inspect(reason)}")
        error
    end
  end

  defp each(labels, write) do
    Enum.reduce_while(labels, :ok, fn label, :ok ->
      case write.(label) do
        :ok -> {:cont, :ok}
        error -> {:halt, error}
      end
    end)
  end

  defp label_names(issue), do: for(%{"name" => name} <- Map.get(issue, "labels", []), do: name)

  defp normalize(label), do: label |> String.trim() |> String.downcase()
end
