defmodule Aiur.AgentTools.Publish do
  @moduledoc "Worker handback for daemon-owned GitHub publication, review, ready transitions, and ticket comments."
  @behaviour Aiur.AgentTools.Handler

  alias Aiur.AgentTools.{Errors, Response}

  @description "Use action publish to hand a commit or format-patch to Aiur for daemon-side push and draft PR creation. Use action review to submit the current-head agent review through the daemon credential. Use action ready to mark that ticket PR ready after checks pass. Use action comment to create or update a comment on this ticket, including the persistent Agent Workpad."
  @input_schema %{
    "type" => "object",
    "additionalProperties" => false,
    "required" => ["action"],
    "oneOf" => [
      %{
        "properties" => %{"action" => %{"const" => "publish"}},
        "required" => ["action", "branch", "base_sha", "title", "body"],
        "anyOf" => [%{"required" => ["commit_sha"]}, %{"required" => ["format_patch"]}]
      },
      %{
        "properties" => %{"action" => %{"const" => "ready"}},
        "required" => ["action", "branch", "base_sha", "head_sha", "pull_request_number", "body"]
      },
      %{
        "properties" => %{"action" => %{"const" => "review"}},
        "required" => ["action", "branch", "base_sha", "head_sha", "pull_request_number", "review_body", "body"]
      },
      %{
        "properties" => %{"action" => %{"const" => "comment"}},
        "required" => ["action", "body"]
      }
    ],
    "properties" => %{
      "action" => %{"type" => "string", "enum" => ["publish", "review", "ready", "comment"]},
      "commit_sha" => %{
        "type" => "string",
        "description" => "Full commit SHA already in this ticket workspace."
      },
      "base_sha" => %{
        "type" => "string",
        "description" => "Full SHA of the base commit used by this work."
      },
      "format_patch" => %{
        "type" => "string",
        "description" => "Output of git format-patch --stdout for a remote worker handback."
      },
      "branch" => %{
        "type" => "string",
        "description" => "The ticket workspace branch, validated by Aiur before publication."
      },
      "head_sha" => %{
        "type" => "string",
        "description" => "Full published PR head SHA returned by action publish."
      },
      "pull_request_number" => %{
        "type" => "integer",
        "minimum" => 1,
        "description" => "PR number returned by action publish."
      },
      "body" => %{
        "type" => "string",
        "description" => "Complete PR body with refreshed tested-head, base, local-test, and pre-pr evidence."
      },
      "review_body" => %{
        "type" => "string",
        "description" => "Current-head agent review with first line Agent review at <head SHA>.",
        "maxLength" => 100_000
      },
      "comment_id" => %{
        "type" => "integer",
        "minimum" => 1,
        "description" => "Existing comment id to update on this ticket; omit to create a comment."
      },
      "title" => %{"type" => "string"}
    }
  }

  @impl true
  def tools, do: ["aiur_publish"]

  @impl true
  def specs,
    do: [
      %{"name" => "aiur_publish", "description" => @description, "inputSchema" => @input_schema}
    ]

  @impl true
  def execute("aiur_publish", arguments, opts) do
    with {:ok, request} <- validate(arguments),
         publisher when is_function(publisher, 1) <- publisher(request["action"], opts),
         {:ok, result} <- publisher.(request) do
      Response.build(true, Jason.encode!(Response.jsonable(result), pretty: true))
    else
      {:error, reason} -> Response.failure(Errors.payload({:publication, reason}))
      _unavailable -> Response.failure(Errors.payload({:publication, :unavailable}))
    end
  end

  defp validate(arguments) when is_map(arguments) do
    case value(arguments, "action") do
      "publish" -> validate_publish(arguments)
      "review" -> validate_review(arguments)
      "ready" -> validate_ready(arguments)
      "comment" -> validate_comment(arguments)
      _ -> {:error, :invalid_action}
    end
  end

  defp validate(_arguments), do: {:error, :invalid_arguments}

  defp validate_publish(arguments) do
    commit = value(arguments, "commit_sha")
    patch = value(arguments, "format_patch")

    with :ok <- validate_source(commit, patch),
         :ok <- validate_publish_fields(arguments) do
      {:ok,
       Map.take(arguments, [
         "action",
         "commit_sha",
         "base_sha",
         "format_patch",
         "branch",
         "title",
         "body"
       ])}
    end
  end

  defp validate_ready(arguments) do
    cond do
      not valid_sha?(value(arguments, "base_sha")) ->
        {:error, :invalid_base_sha}

      not valid_sha?(value(arguments, "head_sha")) ->
        {:error, :invalid_head_sha}

      not is_integer(value(arguments, "pull_request_number")) or
          value(arguments, "pull_request_number") < 1 ->
        {:error, :invalid_pull_request_number}

      not is_binary(value(arguments, "body")) or
          byte_size(value(arguments, "body")) not in 1..1_000_000 ->
        {:error, :invalid_pull_request_body}

      not nonempty?(value(arguments, "branch")) ->
        {:error, :missing_branch}

      true ->
        {:ok,
         Map.take(arguments, [
           "action",
           "base_sha",
           "branch",
           "head_sha",
           "pull_request_number",
           "body"
         ])}
    end
  end

  defp validate_review(arguments) do
    head = value(arguments, "head_sha")
    review_body = value(arguments, "review_body")
    body = value(arguments, "body")

    cond do
      error = validate_review_identity(arguments, head) ->
        error

      error = validate_review_content(review_body, head, body) ->
        error

      true ->
        {:ok, Map.take(arguments, ["action", "branch", "base_sha", "head_sha", "pull_request_number", "review_body", "body"])}
    end
  end

  defp validate_comment(arguments) do
    body = value(arguments, "body")
    comment_id = value(arguments, "comment_id")

    cond do
      not is_binary(body) or byte_size(body) not in 1..1_000_000 ->
        {:error, :invalid_issue_comment}

      not is_nil(comment_id) and (not is_integer(comment_id) or comment_id < 1) ->
        {:error, :invalid_issue_comment_id}

      true ->
        {:ok, Map.take(arguments, ["action", "body", "comment_id"])}
    end
  end

  defp validate_review_identity(arguments, head) do
    cond do
      not nonempty?(value(arguments, "branch")) ->
        {:error, :missing_branch}

      not valid_sha?(value(arguments, "base_sha")) ->
        {:error, :invalid_base_sha}

      not valid_sha?(head) ->
        {:error, :invalid_head_sha}

      not is_integer(value(arguments, "pull_request_number")) or value(arguments, "pull_request_number") < 1 ->
        {:error, :invalid_pull_request_number}

      true ->
        nil
    end
  end

  defp validate_review_content(review_body, head, body) do
    cond do
      not is_binary(review_body) or byte_size(review_body) not in 1..100_000 ->
        {:error, :invalid_agent_review}

      not (String.starts_with?(review_body, "Agent review at #{head}") or String.starts_with?(review_body, "Aiur self-review at #{head}:")) ->
        {:error, :invalid_agent_review}

      not is_binary(body) or byte_size(body) not in 1..1_000_000 ->
        {:error, :invalid_pull_request_body}

      true ->
        nil
    end
  end

  defp validate_source(commit, patch) do
    cond do
      is_binary(commit) and is_nil(patch) and valid_sha?(commit) -> :ok
      is_nil(commit) and is_binary(patch) and byte_size(patch) in 1..200_000 -> :ok
      true -> {:error, :missing_or_invalid_source}
    end
  end

  defp validate_publish_fields(arguments) do
    cond do
      not valid_sha?(value(arguments, "base_sha")) -> {:error, :invalid_base_sha}
      not nonempty?(value(arguments, "branch")) -> {:error, :missing_branch}
      not nonempty?(value(arguments, "title")) -> {:error, :missing_title}
      not nonempty?(value(arguments, "body")) -> {:error, :missing_body}
      true -> :ok
    end
  end

  defp publisher("publish", opts), do: Keyword.get(opts, :publisher)
  defp publisher("review", opts), do: Keyword.get(opts, :review_publisher)
  defp publisher("ready", opts), do: Keyword.get(opts, :ready_publisher)
  defp publisher("comment", opts), do: Keyword.get(opts, :comment_publisher)

  defp valid_sha?(sha), do: is_binary(sha) and Regex.match?(~r/\A[0-9a-f]{40}\z/i, sha)
  defp nonempty?(value), do: is_binary(value) and String.trim(value) != ""
  defp value(map, key), do: Map.get(map, key)
end
