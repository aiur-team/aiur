defmodule Aiur.AgentTools.ReviewThreads do
  @moduledoc """
  Dynamic tool handler for `aiur_reply_review_thread` and `aiur_resolve_review_thread`.
  """

  @behaviour Aiur.AgentTools.Handler

  alias Aiur.AgentTools.Args
  alias Aiur.AgentTools.Errors
  alias Aiur.AgentTools.Response

  @reply_review_thread_description """
  Post a reply to an exact GitHub pull request review thread, then re-fetch
  that thread and verify the latest comment is the agent's reply. Returns
  success only after the read-after-write postcondition passes. This does not
  resolve the thread; use aiur_resolve_review_thread only after a terminal
  "done, no further change" reply has been verified.
  """
  @reply_review_thread_input_schema %{
    "type" => "object",
    "additionalProperties" => false,
    "required" => ["review_thread_id", "body"],
    "properties" => %{
      "review_thread_id" => %{
        "type" => "string",
        "description" => "GitHub PullRequestReviewThread node id, e.g. PRRT_kwD..."
      },
      "body" => %{
        "type" => "string",
        "description" => "Concise reply to post on the review thread."
      }
    }
  }
  @resolve_review_thread_description """
  Resolve an exact GitHub pull request review thread after the agent has posted
  and verified a terminal reply. The exact terminal reply body is required so
  Aiur can re-fetch the thread and confirm that reply is still latest before
  resolving. If GitHub rejects resolution because the token lacks permission,
  the tool returns an explicit not-permitted failure; the verified reply remains
  the durable done signal.
  """
  @resolve_review_thread_input_schema %{
    "type" => "object",
    "additionalProperties" => false,
    "required" => ["review_thread_id", "terminal_reply_body"],
    "properties" => %{
      "review_thread_id" => %{
        "type" => "string",
        "description" => "GitHub PullRequestReviewThread node id, e.g. PRRT_kwD..."
      },
      "terminal_reply_body" => %{
        "type" => "string",
        "description" => "Exact body of the already-verified terminal agent reply that should be latest before resolving."
      }
    }
  }

  @impl true
  @spec tools() :: [String.t()]
  def tools, do: ["aiur_reply_review_thread", "aiur_resolve_review_thread"]

  @impl true
  @spec specs() :: [map()]
  def specs do
    [
      %{
        "name" => "aiur_reply_review_thread",
        "description" => @reply_review_thread_description,
        "inputSchema" => @reply_review_thread_input_schema
      },
      %{
        "name" => "aiur_resolve_review_thread",
        "description" => @resolve_review_thread_description,
        "inputSchema" => @resolve_review_thread_input_schema
      }
    ]
  end

  @impl true
  @spec execute(String.t(), term(), keyword()) :: map()
  def execute("aiur_reply_review_thread", arguments, opts) do
    review_thread_replier =
      Keyword.get(opts, :review_thread_replier) ||
        Application.get_env(:aiur, :review_thread_replier)

    with {:ok, review_thread_id, body} <- normalize_reply_review_thread_arguments(arguments),
         {:ok, github_opts} <- scoped_github_opts(opts),
         replier when is_function(replier, 3) <- review_thread_replier,
         {:ok, response} <- replier.(review_thread_id, body, github_opts) do
      Response.build(true, Response.encode_payload(response))
    else
      nil ->
        Response.failure(Errors.payload(:review_thread_tool_unavailable))

      {:error, reason} ->
        Response.failure(Errors.payload(reason))
    end
  end

  def execute("aiur_resolve_review_thread", arguments, opts) do
    review_thread_resolver =
      Keyword.get(opts, :review_thread_resolver) ||
        Application.get_env(:aiur, :review_thread_resolver)

    with {:ok, review_thread_id, terminal_reply_body} <-
           normalize_resolve_review_thread_arguments(arguments),
         {:ok, github_opts} <- scoped_github_opts(opts),
         resolver when is_function(resolver, 2) <- review_thread_resolver,
         {:ok, response} <-
           resolver.(review_thread_id, Keyword.put(github_opts, :terminal_reply_body, terminal_reply_body)) do
      Response.build(true, Response.encode_payload(response))
    else
      nil ->
        Response.failure(Errors.payload(:review_thread_tool_unavailable))

      {:error, reason} ->
        Response.failure(Errors.payload(reason))
    end
  end

  defp scoped_github_opts(opts) do
    case Keyword.fetch(opts, :expected_pr_number) do
      {:ok, number} when is_integer(number) and number > 0 ->
        {:ok, [expected_pr_number: number]}

      {:ok, _unavailable} ->
        {:error, :review_thread_scope_unavailable}

      :error ->
        {:ok, []}
    end
  end

  @spec normalize_reply_review_thread_arguments(term()) ::
          {:ok, String.t(), String.t()} | {:error, atom()}
  def normalize_reply_review_thread_arguments(arguments) when is_map(arguments) do
    with {:ok, review_thread_id} <-
           Args.string(arguments, "review_thread_id", :missing_review_thread_id),
         {:ok, body} <-
           Args.string(arguments, "body", :missing_review_thread_body) do
      {:ok, review_thread_id, body}
    end
  end

  def normalize_reply_review_thread_arguments(_arguments),
    do: {:error, :invalid_review_thread_reply_arguments}

  @spec normalize_resolve_review_thread_arguments(term()) ::
          {:ok, String.t(), String.t()} | {:error, atom()}
  def normalize_resolve_review_thread_arguments(arguments) when is_map(arguments) do
    with {:ok, review_thread_id} <-
           Args.string(arguments, "review_thread_id", :missing_review_thread_id),
         {:ok, terminal_reply_body} <-
           Args.string(
             arguments,
             "terminal_reply_body",
             :missing_review_thread_terminal_reply_body
           ) do
      {:ok, review_thread_id, terminal_reply_body}
    end
  end

  def normalize_resolve_review_thread_arguments(_arguments),
    do: {:error, :invalid_review_thread_resolution_arguments}
end
