defmodule Aiur.AgentTools.Publish.Schema do
  @moduledoc false

  @schema %{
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
        "properties" => %{"action" => %{"const" => "status"}},
        "required" => ["action", "branch", "pull_request_number"]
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
      "action" => %{"type" => "string", "enum" => ["publish", "status", "review", "ready", "comment"]},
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

  @spec schema() :: map()
  def schema, do: @schema
end
