defmodule Aiur.PrMerge.Rules do
  @moduledoc false

  alias Aiur.PrMerge.Client

  @spec read(function(), String.t(), String.t(), map()) :: {:ok, map()} | {:error, String.t()}
  def read(api, repo, base, _user) do
    path = "repos/#{repo}/rules/branches/#{URI.encode(base, &URI.char_unreserved?/1)}"

    with {:ok, rules} when is_list(rules) <- api.("get", path, nil),
         true <- Enum.all?(rules, &valid_rule?/1) or {:error, "invalid branch rules observation"},
         true <- not Enum.any?(rules, &(&1["type"] == "workflows")) or {:error, "required workflow rules are not supported; wait for GitHub CI"},
         {:ok, protection} when is_map(protection) <- protection(api, repo, base),
         {:ok, legacy} <- legacy_checks(protection["required_status_checks"]) do
      {:ok, merge_rules(rules, protection, legacy)}
    else
      {:error, _reason} = error -> error
      _ -> {:error, "invalid branch rules observation"}
    end
  end

  @doc "Reads rules for a local merge using Contents and Metadata access."
  @spec read_for_local(function(), String.t(), String.t()) :: {:ok, map()} | {:error, term()}
  def read_for_local(api, repo, base) do
    encoded = URI.encode(base, &URI.char_unreserved?/1)

    with {:ok, %{"protected" => protected?, "commit" => %{"sha" => sha}} = branch} when is_boolean(protected?) and is_binary(sha) <-
           api.("get", "repos/#{repo}/branches/#{encoded}", nil),
         {:ok, protection} <- branch_protection(branch),
         {:ok, legacy} <- legacy_checks(protection["required_status_checks"]),
         {:ok, rules} <- local_rules(api, "repos/#{repo}/rules/branches/#{encoded}", protected?),
         true <- Enum.all?(rules, &valid_rule?/1) and not Enum.any?(rules, &(&1["type"] == "workflows")) do
      {:ok, Map.put(merge_rules(rules, protection, legacy), :base_sha, sha)}
    else
      {:error, _} = error -> error
      _ -> {:error, :local_queue_branch_rules_unconfirmed}
    end
  end

  defp branch_protection(%{"protected" => false}), do: {:ok, %{}}
  defp branch_protection(%{"protection" => %{"required_status_checks" => %{} = _checks} = protection}), do: {:ok, protection}
  defp branch_protection(_), do: {:error, :local_queue_branch_protection_unconfirmed}

  defp local_rules(api, path, protected?) do
    case Client.pages(api, path) do
      {:error, {:ci_readiness_plan_limit, _}} when not protected? -> {:ok, []}
      result -> result
    end
  end

  defp merge_rules(rules, protection, legacy) do
    required = for %{"type" => "required_status_checks", "parameters" => %{"required_status_checks" => checks}} <- rules, check <- checks, do: check_name(check)

    %{
      required: Enum.uniq(required ++ legacy),
      merge_queue: Enum.any?(rules, &(&1["type"] == "merge_queue")),
      native_review_required: native_review_required?(rules, protection)
    }
  end

  defp native_review_required?(rules, protection) do
    enforced_review?(protection["required_pull_request_reviews"], "dismiss_stale_reviews") or
      Enum.any?(rules, fn rule -> rule["type"] == "pull_request" and enforced_review?(rule["parameters"], "dismiss_stale_reviews_on_push") end)
  end

  defp enforced_review?(%{"required_approving_review_count" => count} = rule, stale_key) when is_integer(count) and count > 0, do: rule[stale_key] == true
  defp enforced_review?(_, _), do: false

  defp valid_rule?(%{"type" => "required_status_checks", "parameters" => %{"required_status_checks" => checks}}) when is_list(checks),
    do: Enum.all?(checks, &valid_check?/1)

  defp valid_rule?(%{"type" => "required_status_checks"}), do: false
  defp valid_rule?(%{"type" => type}) when is_binary(type), do: type != ""
  defp valid_rule?(_rule), do: false

  defp valid_check?(%{"context" => name}) when is_binary(name), do: name != ""
  defp valid_check?(_check), do: false

  defp legacy_checks(nil), do: {:ok, []}

  defp legacy_checks(%{"checks" => checks}) when is_list(checks) do
    if Enum.all?(checks, &valid_check?/1), do: {:ok, Enum.map(checks, &check_name/1)}, else: {:error, "invalid legacy check observation"}
  end

  defp legacy_checks(%{"contexts" => contexts}) when is_list(contexts) do
    if Enum.all?(contexts, &(is_binary(&1) and &1 != "")), do: {:ok, contexts}, else: {:error, "invalid legacy check observation"}
  end

  defp legacy_checks(_checks), do: {:error, "invalid legacy check observation"}

  defp check_name(%{"context" => name, "integration_id" => id}) when is_integer(id) and id > 0, do: "#{name} (app #{id})"
  defp check_name(%{"context" => name, "app_id" => id}) when is_integer(id) and id > 0, do: "#{name} (app #{id})"
  defp check_name(%{"context" => name}), do: name

  defp protection(api, repo, base) do
    case api.("get", "repos/#{repo}/branches/#{URI.encode(base, &URI.char_unreserved?/1)}/protection", nil) do
      {:error, "GitHub 404:" <> _} -> {:ok, %{}}
      result -> result
    end
  end
end
