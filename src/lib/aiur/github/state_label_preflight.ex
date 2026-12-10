defmodule Aiur.GitHub.StateLabelPreflight do
  @moduledoc """
  Verifies that the configured repository carries every `<prefix>:<state>`
  label the orchestrator dispatches on.

  A repo with no state labels is silently undispatchable: no ticket can be
  labelled into the workflow, so the daemon polls forever and reads as "no work
  left" (#2639). `Aiur.Orchestrator.StateLabelGate` runs this off the
  orchestrator process and raises a needs-attention alert naming the missing
  labels. `{:error, reason}` means the answer is unknown, never that labels are
  missing.
  """

  alias Aiur.GitHub.{Access, Config, Labels}

  @per_page 100
  # Bound the scan: a repository with more labels than this is answered from the
  # pages seen. A false "missing" report is advisory, never a dispatch hold.
  @max_pages 10
  @request_timeout_ms 10_000

  @type result :: %{repo: String.t(), missing: [String.t()], present: [String.t()]}

  @doc "The check the gate runs; overridable through `:state_label_preflight_fun` so orchestrator tests never touch GitHub."
  @spec check_fun() :: (-> {:ok, result()} | {:error, term()})
  def check_fun, do: Application.get_env(:aiur, :state_label_preflight_fun, &check/0)

  @spec check(keyword()) :: {:ok, result()} | {:error, term()}
  def check(opts \\ []) do
    with {:ok, {owner, name}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      required = Labels.state_labels(Config.label_prefix())

      with {:ok, names} <- list_label_names(request_fun, "#{owner}/#{name}", token, 1, []) do
        missing = required -- names
        {:ok, %{repo: "#{owner}/#{name}", missing: missing, present: required -- missing}}
      end
    end
  end

  @doc "Operator-facing sentence naming the missing labels and how to create them."
  @spec format_missing(result()) :: String.t()
  def format_missing(%{repo: repo, missing: missing}) do
    "Repository #{repo} is missing the workflow state labels #{Enum.join(missing, ", ")}. " <>
      "No ticket can be labelled into the workflow until they exist, so dispatch has nothing to pick up. " <>
      "Run `aiur init` with GITHUB_TOKEN set to create them, or create them by hand: " <>
      Enum.map_join(missing, "; ", &Labels.gh_create_command(&1, repo))
  end

  defp list_label_names(request_fun, repo, token, page, acc) do
    url = "#{Access.base_url()}/repos/#{repo}/labels?per_page=#{@per_page}&page=#{page}"

    case request_fun.(%{method: :get, url: url, token: token, timeout_ms: @request_timeout_ms, caller: "state_label_preflight"}) do
      {:ok, %{status: status, body: body}} when status in 200..299 and is_list(body) ->
        names = acc ++ Enum.map(body, & &1["name"])

        if length(body) == @per_page and page < @max_pages,
          do: list_label_names(request_fun, repo, token, page + 1, names),
          else: {:ok, names}

      {:ok, %{status: status}} ->
        {:error, {:github_api_status, status}}

      {:error, reason} ->
        {:error, {:github_api_request, reason}}
    end
  end
end
