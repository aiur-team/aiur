defmodule Aiur.CI.FailureDigest do
  @moduledoc """
  Failure evidence shared by CI consumers. `build/1` reads the configured repository.

  Check-level failures, unknown annotations and truncated reports are never flake-only.
  Signatures exclude known-flake tests and checks proven to contain only known flakes.
  Completed evidence is cached by SHA and check-run identity; open flake issues have a
  60-second classification window. This module does not rerun CI or change ticket state.
  """
  alias Aiur.GitHub.{Access, FailureEvidence, PullRequests}

  defstruct checks: [], tests: [], signature: nil, truncated: false, flake_only: false, test_only: false
  @type t :: %__MODULE__{checks: [map()], tests: [map()] | :unknown, signature: String.t(), truncated: boolean(), flake_only: boolean(), test_only: boolean()}
  @failed ~w(failure timed_out cancelled action_required startup_failure stale)

  @spec build(String.t(), keyword()) :: {:ok, t()} | {:error, term()}
  def build(sha, opts \\ []) do
    with {:ok, ci} <- PullRequests.fetch_commit_ci_status(sha, opts) do
      build_from_ci(sha, ci, opts)
    end
  end

  @spec build_from_ci(String.t(), map(), keyword()) :: {:ok, t()} | {:error, term()}
  def build_from_ci(sha, ci, opts \\ []) do
    with {:ok, {owner, repo}} <- Access.parse_repo() do
      ci = watched_ci(ci, opts)
      runs = ci.check_runs |> Enum.filter(&(&1["status"] == "completed" and &1["conclusion"] in @failed)) |> Enum.sort_by(& &1["id"])
      key = evidence_key(owner, repo, sha, ci)
      evidence = if runs == [], do: %{"annotations" => [], "known" => []}, else: evidence(key, runs, sha, opts)
      issues = if runs == [], do: {:ok, []}, else: FailureEvidence.flake_issues(opts)
      {:ok, digest(runs, ci.commit_status, evidence, issues)}
    end
  end

  defp watched_ci(ci, opts) do
    case Keyword.fetch(opts, :check_suite_ids) do
      {:ok, ids} -> %{ci | check_runs: Enum.filter(ci.check_runs, &(get_in(&1, ["check_suite", "id"]) in ids)), commit_status: %{"statuses" => []}}
      :error -> ci
    end
  end

  defp evidence_key(owner, repo, sha, ci) do
    identities = ci.check_runs |> Enum.map(&Map.take(&1, ~w(id status conclusion))) |> Enum.sort()
    Access.key(:ci_failure_digest, owner, repo, sha <> ":" <> hash(identities))
  end

  defp evidence(key, runs, sha, opts) do
    case Access.fetch_resource(key) do
      {:ok, %{data: data}} -> data
      :miss -> fetch_evidence(key, runs, sha, opts)
    end
  end

  defp fetch_evidence(key, runs, sha, opts) do
    annotations = Enum.map(runs, &read_annotations(&1, opts))
    known = FailureEvidence.known_flakes(sha, opts)
    data = %{"annotations" => annotations, "known" => if(match?({:ok, _}, known), do: elem(known, 1), else: nil)}
    if Enum.all?(annotations, &is_list/1) and match?({:ok, _}, known), do: Access.put_resource(key, data, source: :fetch)
    data
  end

  defp read_annotations(%{"id" => id}, opts) when is_integer(id) and id > 0 do
    case FailureEvidence.annotations(id, opts) do
      {:ok, annotations} -> annotations
      {:error, _} -> nil
    end
  end

  defp read_annotations(_, _), do: nil

  defp digest(runs, status, evidence, issues) do
    known = evidence["known"] || []

    issues =
      case issues do
        {:ok, bodies} -> bodies
        {:error, _} -> []
      end

    checks = Enum.zip_with(runs, evidence["annotations"], &check(&1, &2, known, issues)) ++ legacy_checks(status)
    checks = resolve_derived(checks) |> Enum.map(&Map.delete(&1, :derived_from))
    tests = if Enum.any?(checks, &(&1.tests == :unknown)), do: :unknown, else: Enum.flat_map(checks, & &1.tests)
    signature_checks = checks |> Enum.reject(& &1.flake_only) |> Enum.map(& &1.name) |> Enum.uniq() |> Enum.sort()
    new_tests = checks |> Enum.flat_map(&new_tests/1) |> Enum.uniq() |> Enum.sort()

    %__MODULE__{
      checks: checks,
      tests: tests,
      signature: hash({signature_checks, new_tests}),
      truncated: Enum.any?(checks, & &1.truncated),
      flake_only: checks != [] and Enum.all?(checks, & &1.flake_only),
      test_only: checks != [] and Enum.all?(checks, & &1.test_only)
    }
  end

  defp check(run, annotations, known, issues) do
    parsed = if is_list(annotations), do: Enum.flat_map(annotations, &parse/1), else: []
    truncated = :truncated in parsed
    tests = parsed |> Enum.reject(&(&1 == :truncated)) |> Enum.map(&classify(&1, known, issues))
    unknown = is_nil(annotations) or :unknown in parsed
    tests = if unknown, do: :unknown, else: tests
    proven = proven?(run, unknown, truncated, annotations)
    upstream = derived_from(annotations)
    direct_test_proof = proven and upstream == []

    %{
      id: run["id"],
      name: run["name"],
      url: check_url(run),
      tests: tests,
      truncated: truncated,
      derived_from: if(proven and tests == [], do: upstream, else: []),
      flake_only: direct_test_proof and known_tests?(tests),
      test_only: direct_test_proof and test_list?(tests),
      errors: error_lines(annotations)
    }
  end

  defp check_url(run), do: run["details_url"] || run["html_url"]

  @error_lines 3
  @error_line_max 200

  # The first failure messages the check reported, so a rework reason can quote them;
  # GitHub's own exit-code annotation says nothing the check name does not.
  defp error_lines(annotations) when is_list(annotations) do
    annotations
    |> Enum.filter(&(&1["annotation_level"] == "failure" and is_binary(&1["message"])))
    |> Enum.map(&(&1["message"] |> String.trim() |> String.split("\n", parts: 2) |> hd() |> String.slice(0, @error_line_max)))
    |> Enum.reject(&(&1 == "" or Regex.match?(~r/\AProcess completed with exit code \d+\.\z/, &1)))
    |> Enum.take(@error_lines)
  end

  defp error_lines(_annotations), do: []

  defp proven?(run, unknown, truncated, annotations), do: run["conclusion"] == "failure" and not unknown and not truncated and not other_failures?(annotations)

  defp test_list?(tests), do: is_list(tests) and tests != []

  defp known_tests?(tests), do: tests != [] and Enum.all?(tests, &(&1.classification == :known_flake))

  defp other_failures?(annotations) do
    coverage_exit? = Enum.any?(annotations || [], &routine_coverage_exit?/1)
    derived? = derived_from(annotations) != []
    browser_spec_exit? = Enum.any?(annotations || [], &browser_spec_failure?/1)
    Enum.any?(annotations || [], &substantive_failure?(&1, coverage_exit?, derived?, browser_spec_exit?))
  end

  defp browser_spec_failure?(%{"title" => "aiur-test-failure", "path" => "src/browser/tests/" <> path, "message" => "new-failure :: BrowserSpec :: " <> _}) do
    String.ends_with?(path, ".spec.mjs") and not String.contains?(path, "..")
  end

  defp browser_spec_failure?(_), do: false

  defp routine_coverage_exit?(%{"annotation_level" => "failure", "message" => message}) when is_binary(message),
    do: Regex.match?(~r/\Acoverage partition [1-4] failed with status 2; full log follows in the next step\z/, message)

  defp routine_coverage_exit?(_), do: false

  defp substantive_failure?(%{"annotation_level" => "failure", "message" => message} = annotation, coverage_exit?, derived?, browser_spec_exit?) do
    # GitHub adds its own exit annotation; ignore it only beside the matching coverage wrapper.
    routine_exit = routine_coverage_exit?(annotation) or (coverage_exit? and message == "Process completed with exit code 2.")
    derived_exit = derived? and (annotation["title"] == "aiur-derived-failure" or message == "Process completed with exit code 1.")
    browser_exit = browser_spec_exit? and message == "Process completed with exit code 1."
    annotation["title"] != "aiur-test-failure" and not routine_exit and not derived_exit and not browser_exit
  end

  defp substantive_failure?(%{"annotation_level" => "failure"}, _, _, _), do: true
  defp substantive_failure?(_, _, _, _), do: false

  defp derived_from(annotations) do
    case Enum.filter(annotations || [], &(&1["title"] == "aiur-derived-failure")) do
      [%{"annotation_level" => "failure", "message" => message}] when is_binary(message) ->
        decode_names(message)

      _ ->
        []
    end
  end

  defp decode_names(message) do
    case Jason.decode(message) do
      {:ok, names} when is_list(names) and names != [] -> if Enum.all?(names, &(is_binary(&1) and &1 != "")), do: Enum.uniq(names), else: []
      _ -> []
    end
  end

  defp resolve_derived([]), do: []

  defp resolve_derived(checks) do
    # Bounded propagation leaves missing dependencies and cycles conservative.
    Enum.reduce(1..length(checks), checks, fn _, current ->
      Enum.map(current, fn check ->
        names = Map.get(check, :derived_from, [])
        upstream = Enum.filter(current, &(&1.name in names))
        proven = names != [] and Enum.sort(Enum.map(upstream, & &1.name)) == Enum.sort(names) and Enum.all?(upstream, & &1.flake_only)
        test_proven = names != [] and Enum.sort(Enum.map(upstream, & &1.name)) == Enum.sort(names) and Enum.all?(upstream, & &1.test_only)
        check |> Map.update!(:flake_only, &(&1 or proven)) |> Map.update!(:test_only, &(&1 or test_proven))
      end)
    end)
  end

  defp parse(%{"title" => "aiur-test-failure", "message" => "truncated :: " <> _}), do: [:truncated]

  defp parse(%{"title" => "aiur-test-failure", "message" => message} = annotation) when is_binary(message) do
    case String.split(message, " :: ", parts: 3) do
      [class, module, name] when class in ~w(known-flake new-failure) and module != "" and name != "" -> [%{identity: module <> " :: " <> name, path: annotation["path"]}]
      _ -> [:unknown]
    end
  end

  defp parse(%{"title" => "aiur-test-failure"}), do: [:unknown]
  defp parse(_), do: []

  defp classify(:unknown, _, _), do: :unknown

  defp classify(test, known, issues) do
    known? = test.identity in known or Enum.any?(issues, &issue_names_test?(&1, test.identity))
    Map.put(test, :classification, if(known?, do: :known_flake, else: :new_failure))
  end

  defp issue_names_test?(issue, identity) do
    # Exact text, bounded by a line or Markdown code delimiter; never a partial test-name match.
    pattern = ~r/(?:^|[\r\n`])#{Regex.escape(identity)}(?:$|[\r\n`])/m
    Enum.any?([issue["title"], issue["body"]], &(is_binary(&1) and Regex.match?(pattern, &1)))
  end

  defp legacy_checks(status) do
    status
    |> Map.get("statuses", [])
    |> Enum.filter(&(&1["state"] in ~w(failure error)))
    |> Enum.map(&%{id: nil, name: &1["context"], url: &1["target_url"], tests: [], truncated: false, flake_only: false, test_only: false, errors: []})
  end

  defp new_tests(%{tests: :unknown}), do: []
  defp new_tests(check), do: check.tests |> Enum.filter(&(&1.classification == :new_failure)) |> Enum.map(& &1.identity)
  defp hash(value), do: :crypto.hash(:sha256, :erlang.term_to_binary(value)) |> Base.encode16(case: :lower)
end
