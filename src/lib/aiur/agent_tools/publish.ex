defmodule Aiur.AgentTools.Publish do
  @moduledoc "Worker handback for daemon-owned GitHub publication, review, ready transitions, and ticket comments."
  @behaviour Aiur.AgentTools.Handler

  alias Aiur.AgentTools.{Errors, Response}
  alias Aiur.AgentTools.Publish.{Request, Schema}
  alias Aiur.GitHub.Config, as: GitHubConfig

  @description "Use action publish to hand a commit or format-patch to Aiur for daemon-side push and draft PR creation. Use action status to inspect the current ticket PR through daemon-authenticated GitHub reads. Use action review to submit the current-head agent review through the daemon credential. Use action ready to mark that ticket PR ready after checks pass. Use action comment to create or update a comment on this ticket, including the persistent Agent Workpad."

  # Offered only under `tracker.github.publication: daemon` (#5701); under the
  # default `agent` mode agents publish with their own credential file.
  @impl true
  def tools, do: if(GitHubConfig.daemon_publication?(), do: ["aiur_publish"], else: [])

  @impl true
  def specs do
    if GitHubConfig.daemon_publication?(),
      do: [%{"name" => "aiur_publish", "description" => @description, "inputSchema" => Schema.schema()}],
      else: []
  end

  @impl true
  def execute("aiur_publish", arguments, opts) do
    with {:ok, request} <- Request.validate(arguments),
         publisher when is_function(publisher, 1) <- publisher(request["action"], opts),
         {:ok, result} <- publisher.(request) do
      Response.build(true, Jason.encode!(Response.jsonable(result), pretty: true))
    else
      {:error, reason} -> Response.failure(Errors.payload({:publication, reason}))
      _unavailable -> Response.failure(Errors.payload({:publication, :unavailable}))
    end
  end

  defp publisher("publish", opts), do: Keyword.get(opts, :publisher)
  defp publisher("status", opts), do: Keyword.get(opts, :status_publisher)
  defp publisher("review", opts), do: Keyword.get(opts, :review_publisher)
  defp publisher("ready", opts), do: Keyword.get(opts, :ready_publisher)
  defp publisher("comment", opts), do: Keyword.get(opts, :comment_publisher)
end
