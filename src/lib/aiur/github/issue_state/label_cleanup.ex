defmodule Aiur.GitHub.IssueState.LabelCleanup do
  @moduledoc false

  alias Aiur.GitHub.{IssueState, StatePolicy}

  @spec remove_state_labels(
          function(),
          String.t(),
          String.t(),
          String.t(),
          String.t(),
          map(),
          String.t(),
          keyword()
        ) ::
          :ok | {:error, term()}
  def remove_state_labels(
        request_fun,
        token,
        owner,
        repo,
        issue_number,
        issue_body,
        prefix,
        opts \\ []
      ) do
    excluded = Keyword.get(opts, :exclude, []) |> Enum.map(&String.downcase/1)

    forced = Keyword.get(opts, :force_remove, []) |> Enum.map(&String.downcase/1)

    issue_body
    |> labels_for_removal(prefix, forced, Keyword.get(opts, :forced_only, false))
    |> Enum.reject(fn label ->
      (Keyword.get(opts, :clear_terminal_state_overrides, false) and
         StatePolicy.terminal_state_label?(label, prefix) and String.downcase(label) not in forced) or
        String.downcase(label) in excluded or
        (preserved?(label, prefix) and not clear_override?(opts, label, prefix) and
           String.downcase(label) not in forced)
    end)
    |> remove_labels(request_fun, token, owner, repo, issue_number, opts)
  end

  @spec remove_active_state_labels(
          function(),
          String.t(),
          String.t(),
          String.t(),
          String.t(),
          map(),
          String.t(),
          keyword()
        ) ::
          :ok | {:error, term()}
  def remove_active_state_labels(
        request_fun,
        token,
        owner,
        repo,
        issue_number,
        issue_body,
        prefix,
        opts \\ []
      ) do
    excluded = Keyword.get(opts, :exclude, []) |> Enum.map(&String.downcase/1)

    issue_body
    |> labels(prefix)
    |> Enum.reject(fn label ->
      StatePolicy.terminal_state_label?(label, prefix) or
        String.downcase(label) in excluded or
        (preserved?(label, prefix) and not clear_override?(opts, label, prefix) and
           String.downcase(label) not in (Keyword.get(opts, :force_remove, []) |> Enum.map(&String.downcase/1)))
    end)
    |> remove_labels(request_fun, token, owner, repo, issue_number, opts)
  end

  defp labels_for_removal(issue, _prefix, forced, true), do: Enum.filter(label_names(issue), &(String.downcase(&1) in forced))
  defp labels_for_removal(issue, prefix, _forced, false), do: labels(issue, prefix)

  defp labels(issue, prefix), do: Enum.filter(label_names(issue), &String.starts_with?(&1, "#{prefix}:"))

  defp label_names(issue), do: Enum.map(Map.get(issue, "labels", []), &Map.get(&1, "name", ""))

  defp preserved?(label, prefix), do: IssueState.preserved_prefixed_label?(label, prefix)

  defp clear_override?(opts, label, prefix) do
    Keyword.get(opts, :clear_terminal_state_overrides, false) and
      String.downcase(label) in ["#{prefix}:parked", "#{prefix}:paused"]
  end

  defp remove_labels([], _request_fun, _token, _owner, _repo, _issue_number, _opts), do: :ok

  defp remove_labels(labels, request_fun, token, owner, repo, issue_number, opts) do
    {last, preceding} = List.pop_at(labels, -1)

    with :ok <- remove_each(preceding, request_fun, token, owner, repo, issue_number),
         do: IssueState.delete_issue_label(request_fun, token, owner, repo, issue_number, last, on_labels: Keyword.get(opts, :on_labels))
  end

  defp remove_each(labels, request_fun, token, owner, repo, issue_number) do
    Enum.reduce_while(labels, :ok, fn label, :ok ->
      case IssueState.delete_issue_label(request_fun, token, owner, repo, issue_number, label) do
        :ok -> {:cont, :ok}
        {:error, _reason} = error -> {:halt, error}
      end
    end)
  end
end
