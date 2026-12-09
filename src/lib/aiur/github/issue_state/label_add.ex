defmodule Aiur.GitHub.IssueState.LabelAdd do
  @moduledoc false

  alias Aiur.GitHub.{Access, IssueState, Labels, WriteThrough}
  alias Aiur.GitHub.IssueState.ObservedState

  @spec add(function(), String.t(), String.t(), String.t(), String.t(), String.t()) ::
          :ok | {:error, term()}
  def add(request_fun, token, owner, repo, issue_number, label) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/#{issue_number}/labels"

    case request_fun.(%{method: :post, url: url, token: token, body: %{"labels" => [label]}}) do
      {:ok, %{status: status, body: labels}} when status in [200, 201] ->
        WriteThrough.issue_labels(issue_number, labels)
        :ok

      {:ok, %{status: status}} when status in [200, 201] ->
        :ok

      {:ok, %{status: _status} = response} ->
        {:error, Access.github_status_error(response)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  @spec replace_claim(map(), map(), String.t()) :: :ok | {:error, term()}
  def replace_claim(context, issue, target) do
    {labels, _status, _category} = Labels.orphan_release_labels(ObservedState.label_names(issue), context.prefix, target)
    request = %{method: :put, url: context.issue_url <> "/labels", token: context.token, body: %{"labels" => labels}}

    case context.request_fun.(request) do
      {:ok, %{status: 200, body: returned}} when is_list(returned) ->
        WriteThrough.issue_labels(context.issue_number, returned)
        observed = Enum.map(returned, &Map.get(&1, "name"))

        if MapSet.new(observed, &IssueState.normalize_label_name/1) == MapSet.new(labels, &IssueState.normalize_label_name/1),
          do: :ok,
          else: {:error, {:state_label_verification_failed, :orphan_release_labels_mismatch}}

      {:ok, %{status: 200}} ->
        {:error, {:state_label_verification_failed, :orphan_release_labels_missing}}

      {:ok, %{status: _status} = response} ->
        {:error, Access.github_status_error(response)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end
end
