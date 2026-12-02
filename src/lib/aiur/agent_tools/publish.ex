defmodule Aiur.AgentTools.Publish do
  @moduledoc "Worker handback for daemon-owned branch publication and pull-request creation."
  @behaviour Aiur.AgentTools.Handler

  alias Aiur.AgentTools.{Errors, Response}

  @description "Hand a commit or format-patch to Aiur. The daemon validates the ticket branch, pushes it with its configured GitHub credential, and opens a draft pull request against the ticket's authorized base."
  @input_schema %{
    "type" => "object",
    "additionalProperties" => false,
    "required" => ["branch", "base_sha", "title", "body"],
    "properties" => %{
      "commit_sha" => %{"type" => "string", "description" => "Full commit SHA already in this ticket workspace."},
      "base_sha" => %{"type" => "string", "description" => "Full SHA of the base commit used by this work."},
      "format_patch" => %{"type" => "string", "description" => "Output of git format-patch --stdout for a remote worker handback."},
      "branch" => %{"type" => "string", "description" => "The ticket workspace branch, validated by Aiur before publication."},
      "title" => %{"type" => "string"},
      "body" => %{"type" => "string"}
    }
  }

  @impl true
  def tools, do: ["aiur_publish"]

  @impl true
  def specs, do: [%{"name" => "aiur_publish", "description" => @description, "inputSchema" => @input_schema}]

  @impl true
  def execute("aiur_publish", arguments, opts) do
    with {:ok, request} <- validate(arguments),
         publish when is_function(publish, 1) <- Keyword.get(opts, :publisher),
         {:ok, result} <- publish.(request) do
      Response.build(true, Jason.encode!(Response.jsonable(result), pretty: true))
    else
      {:error, reason} -> Response.failure(Errors.payload({:publication, reason}))
      _unavailable -> Response.failure(Errors.payload({:publication, :unavailable}))
    end
  end

  defp validate(arguments) when is_map(arguments) do
    commit = value(arguments, "commit_sha")
    patch = value(arguments, "format_patch")

    with :ok <- validate_source(commit, patch),
         :ok <- validate_fields(arguments) do
      {:ok, Map.take(arguments, ["commit_sha", "base_sha", "format_patch", "branch", "title", "body"])}
    end
  end

  defp validate(_arguments), do: {:error, :invalid_arguments}

  defp validate_source(commit, patch) do
    cond do
      not is_nil(commit) and is_nil(patch) and valid_sha?(commit) -> :ok
      is_nil(commit) and is_binary(patch) and byte_size(patch) in 1..200_000 -> :ok
      true -> {:error, :missing_or_invalid_source}
    end
  end

  defp validate_fields(arguments) do
    cond do
      not valid_sha?(value(arguments, "base_sha")) -> {:error, :invalid_base_sha}
      not nonempty?(value(arguments, "branch")) -> {:error, :missing_branch}
      not nonempty?(value(arguments, "title")) -> {:error, :missing_title}
      not nonempty?(value(arguments, "body")) -> {:error, :missing_body}
      true -> :ok
    end
  end

  defp valid_sha?(sha), do: is_binary(sha) and Regex.match?(~r/\A[0-9a-f]{40}\z/i, sha)
  defp nonempty?(value), do: is_binary(value) and String.trim(value) != ""
  defp value(map, key), do: Map.get(map, key)
end
