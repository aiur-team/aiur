defmodule Aiur.AgentTools.WorkflowStage do
  @moduledoc "A worker's tool for running the native workflow stages of its own ticket."
  @behaviour Aiur.AgentTools.Handler

  alias Aiur.AgentTools.Response

  @operations ~w(show claim complete refresh revise send_back)

  @impl true
  def tools, do: ["aiur_workflow_stage"]

  @impl true
  def specs do
    [
      %{
        "name" => "aiur_workflow_stage",
        "description" =>
          "Run the native workflow stages of your own ticket. `show` returns the instance. " <>
            "`claim` a ready attempt for a lease token, then `complete` it with its output, `refresh` the request comments, " <>
            "`revise` the plan, or `send_back` to an earlier work stage. Gates are Commands; you do not answer them.",
        "inputSchema" => %{
          "type" => "object",
          "additionalProperties" => false,
          "required" => ["operation"],
          "properties" => %{
            "operation" => %{"type" => "string", "enum" => @operations},
            "attempt" => %{"type" => "string", "description" => "The attempt ID from `show`."},
            "token" => %{"type" => "string", "description" => "The lease token from `claim`. Repeat `claim` with it to renew."},
            "output" => %{"type" => "object", "description" => "The stage result for `complete`, such as an artifact reference."},
            "artifacts" => %{"type" => "array", "items" => %{"type" => "object"}},
            "plan" => %{"type" => "string"},
            "context" => %{"type" => "array", "items" => %{"type" => "string"}},
            "to" => %{"type" => "string", "description" => "The earlier work stage for `send_back`."},
            "reason" => %{"type" => "string"}
          }
        }
      }
    ]
  end

  @impl true
  def execute("aiur_workflow_stage", arguments, _opts) when not is_map(arguments),
    do: Response.failure(%{error: "invalid_arguments", message: "arguments must be an object"})

  def execute("aiur_workflow_stage", %{"output" => output}, _opts) when not is_map(output),
    do: Response.failure(%{error: "invalid_arguments", message: "output must be an object"})

  def execute("aiur_workflow_stage", arguments, opts) do
    with run when is_function(run, 1) <- opts[:workflow_stage],
         %{"operation" => operation} when operation in @operations <- arguments,
         {:ok, result} <- run.(arguments |> Map.delete("operation") |> Map.put("op", operation)) do
      Response.build(true, Jason.encode!(result))
    else
      {:error, {:invalid_workflow, message}} -> Response.failure(%{error: "invalid_workflow", message: message})
      {:error, :not_found} -> Response.failure(%{error: "no_workflow_instance"})
      {:error, reason} when is_atom(reason) -> Response.failure(%{error: Atom.to_string(reason)})
      %{} -> Response.failure(%{error: "invalid_operation", supported: @operations})
      _ -> Response.failure(%{error: "workflow_engine_unavailable"})
    end
  end
end
