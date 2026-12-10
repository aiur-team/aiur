defmodule Aiur.GitHub.Publication.Body do
  @moduledoc false

  @sha ~r/\A[0-9a-f]{40}\z/i
  @template_path Path.expand("../../../../../.github/pull_request_template.md", __DIR__)
  @external_resource @template_path
  @template File.read!(@template_path)

  @spec validate_review(String.t(), String.t(), String.t(), String.t() | nil) :: :ok | {:error, term()}
  def validate_review(repo, body, head, base_sha) do
    with true <- Aiur.ReviewPolicy.reviewed_head(body) == head,
         true <- Regex.match?(@sha, base_sha || ""),
         true <- Regex.match?(~r/(?m)^Review: pending$/, body),
         {:ok, policy} <- local_test_policy(),
         [] <- Aiur.PrBodyLint.errors(@template, body, policy: policy, head: head),
         :ok <- Aiur.PrePrEvidence.verify_ready(repo, body, head) do
      :ok
    else
      false -> {:error, :invalid_agent_review_body}
      {:error, reason} -> {:error, reason}
      errors when is_list(errors) -> {:error, {:invalid_pull_request_body, errors}}
    end
  end

  @spec ready(String.t(), String.t(), String.t()) :: {:ok, String.t()} | {:error, term()}
  def ready(body, head, repo) when is_binary(body) do
    with true <- byte_size(body) in 1..1_000_000,
         {:ok, policy} <- local_test_policy(),
         [] <- Aiur.PrBodyLint.errors(@template, body, policy: policy, head: head),
         :ok <- Aiur.PrePrEvidence.verify_ready(repo, body, head) do
      {:ok, body}
    else
      false -> {:error, :invalid_pull_request_body}
      {:error, reason} -> {:error, reason}
      errors when is_list(errors) -> {:error, {:invalid_pull_request_body, errors}}
    end
  end

  def ready(_body, _head, _repo), do: {:error, :invalid_pull_request_body}

  @spec validate_before_push(String.t(), map()) :: :ok | {:error, term()}
  def validate_before_push(body, base) when is_binary(body) and byte_size(body) in 1..1_000_000 do
    with {:ok, policy} <- local_test_policy(),
         body <-
           body
           |> set_evidence_line("Tested head", String.duplicate("0", 40))
           |> set_evidence_line("Base", "#{base.branch} @ #{base.sha}"),
         [] <- Aiur.PrBodyLint.errors(@template, body, policy: policy) do
      :ok
    else
      {:error, reason} -> {:error, reason}
      errors when is_list(errors) -> {:error, {:invalid_pull_request_body, errors}}
    end
  end

  def validate_before_push(_body, _base), do: {:error, :invalid_pull_request_body}

  @spec close_issue(String.t(), String.t()) :: String.t()
  def close_issue(body, identifier) do
    if String.contains?(body, "Closes ##{identifier}"),
      do: body,
      else: "Closes ##{identifier}\n\n" <> body
  end

  @spec finalize(String.t(), String.t(), map()) :: {:ok, String.t()} | {:error, term()}
  def finalize(body, head_sha, base) do
    with {:ok, policy} <- local_test_policy() do
      body =
        body
        |> set_evidence_line("Tested head", head_sha)
        |> set_evidence_line("Base", "#{base.branch} @ #{base.sha}")

      case Aiur.PrBodyLint.errors(@template, body, policy: policy, head: head_sha) do
        [] -> {:ok, body}
        errors -> {:error, {:invalid_pull_request_body, errors}}
      end
    end
  end

  defp set_evidence_line(body, label, value) do
    pattern = Regex.compile!("(?m)^#{Regex.escape(label)}:.*$")

    if Regex.match?(pattern, body) do
      Regex.replace(pattern, body, "#{label}: #{value}", global: false)
    else
      Regex.replace(~r/(?m)^## Local tests\s*\n/, body, "## Local tests\n\n#{label}: #{value}\n", global: false)
    end
  end

  defp local_test_policy do
    case Aiur.MergePolicy.current() do
      %{local_tests: policy} when is_atom(policy) or is_binary(policy) -> {:ok, to_string(policy)}
      _ -> {:error, :merge_policy_unavailable}
    end
  rescue
    _error -> {:error, :merge_policy_unavailable}
  end
end
