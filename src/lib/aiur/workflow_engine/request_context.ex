defmodule Aiur.WorkflowEngine.RequestContext do
  @moduledoc """
  Daemon-side reads a workflow stage uses to take in fresh request context and to verify its result.

  Ticket comments become request context entries. The engine keeps only entries it has not seen, and
  marks each with whether its author is trusted, so a stage treats untrusted bodies as data.
  """

  alias Aiur.AgentRunner.RequiredEvidence
  alias Aiur.{Issue, Tracker}

  @spec comments(String.t(), (String.t() -> {:ok, [map()]} | {:error, term()})) :: {:ok, [map()]} | {:error, term()}
  def comments(identifier, fetch) do
    case fetch.(identifier) do
      {:ok, comments} when is_list(comments) -> {:ok, comments |> Enum.map(&entry/1) |> Enum.reject(&skip?/1)}
      {:error, _} = error -> error
      _other -> {:error, :invalid_comments}
    end
  end

  @doc "Lists required handoff evidence (`gates.handoff.required_evidence`) missing at `head`."
  @spec evidence(String.t(), String.t(), (Issue.t(), String.t() -> [String.t()])) :: {:ok, [String.t()]} | {:error, term()}
  def evidence(id, head, check) do
    case Tracker.fetch_issue_states_by_ids([id]) do
      {:ok, [%Issue{id: ^id} = issue]} -> {:ok, check.(issue, head)}
      {:ok, _} -> {:error, :not_found}
      {:error, _} = error -> error
    end
  end

  # A verification stage has no workspace on the daemon, so report evidence is checked again at the
  # worker's human-review handoff. Required PR checks are checked here at the verified head.
  @spec required_evidence(Issue.t(), String.t()) :: [String.t()]
  def required_evidence(%Issue{labels: labels}, head) do
    case RequiredEvidence.check(labels || [], nil, head, []) do
      :ok -> []
      {:missing, missing} -> missing
    end
  end

  defp entry(comment) do
    %{
      id: to_string(field(comment, "id") || ""),
      author: author(comment),
      trusted: Map.get(comment, :authoritative) == true,
      at: field(comment, "updated_at") || field(comment, "created_at"),
      body: field(comment, "body") || ""
    }
  end

  defp skip?(%{id: ""}), do: true
  defp skip?(%{body: body}), do: body |> String.trim_leading() |> String.starts_with?("## Agent Workpad")

  defp author(comment) do
    case field(comment, "user") || field(comment, "author") do
      %{} = user -> field(user, "login")
      login when is_binary(login) -> login
      _ -> nil
    end
  end

  defp field(map, key) when is_map(map) do
    case Map.get(map, key) do
      nil -> Map.get(map, String.to_existing_atom(key))
      value -> value
    end
  rescue
    ArgumentError -> nil
  end
end
