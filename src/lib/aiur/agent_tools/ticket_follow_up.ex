defmodule Aiur.AgentTools.TicketFollowUp do
  @moduledoc "A worker's tool for finding, creating or updating a linked follow-up."
  @behaviour Aiur.AgentTools.Handler

  alias Aiur.AgentTools.Response

  @impl true
  def tools, do: ["aiur_ticket_follow_up"]

  @impl true
  def specs do
    [
      %{
        "name" => "aiur_ticket_follow_up",
        "description" => "Find matching tickets for a follow-up. Send the same proposal and receipt to update a match or file distinct work.",
        "inputSchema" => %{
          "type" => "object",
          "additionalProperties" => false,
          "required" => ["operation", "title"],
          "properties" => %{
            "operation" => %{"type" => "string", "enum" => ~w(find create update)},
            "title" => %{"type" => "string"},
            "body" => %{"type" => "string"},
            "paths" => %{"type" => "array", "items" => %{"type" => "string"}},
            "receipt" => %{"type" => "string"},
            "reason" => %{"type" => "string"},
            "target" => %{
              "type" => "object",
              "properties" => %{"repository" => %{"type" => "string"}, "number" => %{"type" => "integer"}},
              "required" => ["repository", "number"]
            }
          }
        }
      }
    ]
  end

  @impl true
  def execute("aiur_ticket_follow_up", arguments, opts) do
    with submit when is_function(submit, 1) <- opts[:ticket_follow_up],
         {:ok, result} <- submit.(arguments) do
      Response.build(true, Jason.encode!(result))
    else
      {:error, {:intake_refused, code, review}} -> Response.failure(Map.put(review, :error, code))
      {:error, {:invalid_field, field}} -> Response.failure(%{error: "invalid_field", field: field})
      _ -> Response.failure(%{error: "ticket_intake_unavailable"})
    end
  end
end
