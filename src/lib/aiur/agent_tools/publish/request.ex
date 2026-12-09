defmodule Aiur.AgentTools.Publish.Request do
  @moduledoc false

  @spec validate(map()) :: {:ok, map()} | {:error, atom()}
  def validate(arguments) when is_map(arguments) do
    case value(arguments, "action") do
      "publish" -> validate_publish(arguments)
      "status" -> validate_status(arguments)
      "review" -> validate_review(arguments)
      "ready" -> validate_ready(arguments)
      "comment" -> validate_comment(arguments)
      _ -> {:error, :invalid_action}
    end
  end

  def validate(_arguments), do: {:error, :invalid_arguments}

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

  defp validate_status(arguments) do
    number = value(arguments, "pull_request_number")
    branch = value(arguments, "branch")

    if is_integer(number) and number > 0 and nonempty?(branch),
      do: {:ok, Map.take(arguments, ["action", "branch", "pull_request_number"])},
      else: {:error, :invalid_pull_request_status_request}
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

  defp valid_sha?(sha), do: is_binary(sha) and Regex.match?(~r/\A[0-9a-f]{40}\z/i, sha)
  defp nonempty?(value), do: is_binary(value) and String.trim(value) != ""
  defp value(map, key), do: Map.get(map, key)
end
