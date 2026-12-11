defmodule Aiur.LandingWatch.QuarantinePR do
  @moduledoc """
  Opens a PR that quarantines base-failing tests with expiry metadata.

  A candidate may carry `identities` from one module (or one browser spec); they share one
  branch, so a later failure in a module whose quarantine PR is still open is appended to it.

  Every step is safe to repeat, so a transient GitHub error on one poll is retried on the
  next: an existing branch is moved to the new commit and an existing PR is reused.
  """

  alias Aiur.Config.TrackerSettings
  alias Aiur.GitHub.Access
  alias Aiur.LandingWatch.PolicyLanding
  alias Aiur.LandingWatch.QuarantineDir
  alias Aiur.TestQuarantine

  @branch_prefix "aiur/quarantine/"
  @auto_merge """
  mutation($id: ID!) {
    enablePullRequestAutoMerge(input: {pullRequestId: $id}) { pullRequest { number } }
  }
  """

  @doc "The quarantine directory for a test identity: Playwright tests use the browser one."
  @spec list_path(String.t()) :: String.t()
  def list_path(identity),
    do: if(String.starts_with?(identity, "BrowserSpec :: "), do: QuarantineDir.browser_dir(), else: QuarantineDir.test_dir())

  @doc "The key quarantine candidates are grouped by: the test module, or the browser spec file."
  @spec module_key(String.t()) :: String.t()
  def module_key("BrowserSpec :: " <> rest), do: "BrowserSpec :: " <> hd(String.split(rest, " :: ", parts: 2))
  def module_key(identity), do: hd(String.split(identity, " :: ", parts: 2))

  @spec open(map(), pos_integer(), keyword()) ::
          {:ok, map() | :already_quarantined} | {:error, term()}
  def open(%{identity: identity, observations: observations} = candidate, ticket, opts)
      when is_binary(identity) and is_list(observations) do
    identities = Map.get(candidate, :identities, [identity])
    expiry_cap = Date.add(Date.utc_today(), 14)

    opts =
      Keyword.update(opts, :quarantine_expires_on, expiry_cap, fn
        %Date{} = requested -> if(Date.compare(requested, expiry_cap) == :gt, do: expiry_cap, else: requested)
        _invalid -> expiry_cap
      end)

    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         base <- Keyword.get_lazy(opts, :base_branch, &TrackerSettings.base_branch/0),
         ctx <- %{
           owner: owner,
           repo: repo,
           token: token,
           base: base,
           path: QuarantineDir.ticket_path(list_path(identity), ticket),
           opts: opts
         },
         {:ok, listed} <- list_contents(%{ctx | path: list_path(identity)}),
         [_ | _] = identities <- Enum.reject(identities, &listed?(listed, &1)),
         {:ok, existing} <- list_contents(ctx),
         expires <- expiry(ctx, opts),
         tests_root <- Keyword.get_lazy(opts, :tests_root, &default_test_root/0),
         build <- &entries(identities, ticket, &1, expires, tests_root),
         {:ok, contents} <- build.(existing),
         {:ok, branch} <- branch_name(identity, base),
         {:ok, base_sha, commit_sha} <- reuse_or_publish(ctx, branch, contents, build, title(identities)),
         {:ok, pr} <-
           pull_request(ctx, branch, identities, ticket, observations, base_sha, commit_sha),
         :ok <- maybe_enable_auto_merge(ctx, pr) do
      {:ok, pr}
    else
      [] -> {:ok, :already_quarantined}
      {:error, :already_quarantined} -> {:ok, :already_quarantined}
      {:error, _} = error -> error
    end
  end

  def open(_, _, _), do: {:error, :invalid_quarantine_candidate}

  @spec already_quarantined?(String.t(), keyword()) :: {:ok, boolean()} | {:error, term()}
  def already_quarantined?(identity, opts) when is_binary(identity) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         base <- Keyword.get_lazy(opts, :base_branch, &TrackerSettings.base_branch/0),
         ctx <- %{owner: owner, repo: repo, token: token, base: base, path: list_path(identity), opts: opts},
         {:ok, contents} <- list_contents(ctx) do
      {:ok, listed?(contents, identity)}
    end
  end

  def already_quarantined?(_, _), do: {:error, :invalid_quarantine_identity}

  @doc false
  @spec entry(String.t(), pos_integer(), String.t(), Date.t() | nil) :: {:ok, String.t()} | {:error, term()}
  def entry(identity, ticket, contents, expires),
    do: entry(identity, ticket, contents, expires, default_test_root())

  @doc false
  @spec entry(String.t(), pos_integer(), String.t(), Date.t() | nil, Path.t()) ::
          {:ok, String.t()} | {:error, term()}
  def entry(identity, ticket, contents, expires, tests_root) do
    case String.split(identity, " :: ", parts: 2) do
      [module, name] ->
        {module, name} = quarantine_identity(module, name, tests_root)
        fields = quarantine_fields(module, name, ticket, expires)

        line = Enum.join(fields, "\t")

        cond do
          listed?(contents, identity) -> {:error, :already_quarantined}
          # Never open a PR whose entry the CI list parsers would reject.
          module != "BrowserSpec" and match?({:error, _}, TestQuarantine.parse(line)) -> {:error, {:invalid_quarantine_entry, line}}
          true -> {:ok, TestQuarantine.insert_sorted(contents, line)}
        end

      _ ->
        {:error, :invalid_quarantine_identity}
    end
  end

  defp entries(identities, ticket, contents, expires, tests_root) do
    Enum.reduce_while(identities, {:error, :already_quarantined}, fn identity, acc ->
      current = if match?({:ok, _}, acc), do: elem(acc, 1), else: contents

      case entry(identity, ticket, current, expires, tests_root) do
        {:ok, updated} -> {:cont, {:ok, updated}}
        {:error, :already_quarantined} -> {:cont, acc}
        {:error, _} = error -> {:halt, error}
      end
    end)
  end

  defp quarantine_identity(module, name, tests_root) do
    if module == "BrowserSpec" do
      {module, name}
    else
      exunit_quarantine_identity(module, name, tests_root)
    end
  end

  defp exunit_quarantine_identity(module, name, tests_root) do
    occurrences = TestQuarantine.test_name_occurrences(name, tests_root)
    unique_in_module? = match?([{^module, _, _}], occurrences)

    if unique_in_module?, do: {module, name}, else: {module, "*"}
  end

  defp default_test_root do
    cwd = File.cwd!()
    candidates = [Path.join(cwd, "src/test"), Path.join(cwd, "test")]
    Enum.find(candidates, &File.dir?/1) || hd(candidates)
  end

  defp quarantine_fields("BrowserSpec", name, ticket, _expires) do
    case Regex.run(~r/\A(src\/browser\/tests\/.+\.spec\.mjs) :: (.+) :: (\d+)\z/, name, capture: :all_but_first) do
      [spec, title, line] -> ["BrowserSpec", spec, title, line, "##{ticket}"]
      _ -> ["BrowserSpec", name, "##{ticket}"]
    end
  end

  defp quarantine_fields(module, name, ticket, expires),
    do: [module, name, "##{ticket}"] ++ if(expires, do: [Date.to_iso8601(expires)], else: [])

  defp expiry(ctx, opts), do: if(browser?(ctx), do: nil, else: Keyword.fetch!(opts, :quarantine_expires_on))
  defp browser?(ctx), do: String.starts_with?(ctx.path, QuarantineDir.browser_dir())

  defp listed?(contents, identity) do
    [module, name] = String.split(identity, " :: ", parts: 2)

    case {module, String.split(name, " :: ", parts: 3)} do
      {"BrowserSpec", [spec, title, source_line]} ->
        contents
        |> String.split("\n")
        |> Enum.any?(&browser_entry_covers?(&1, spec, title, source_line))

      _ ->
        contents
        |> String.split("\n")
        |> Enum.any?(fn line ->
          String.starts_with?(line, module <> "\t" <> name <> "\t") or
            String.starts_with?(line, module <> "\t*\t")
        end)
    end
  end

  defp browser_entry_covers?(line, spec, title, source_line) do
    case String.split(line, "\t") do
      ["BrowserSpec", ^spec, "#" <> _ticket] -> true
      ["BrowserSpec", ^spec, ^title, ^source_line, "#" <> _ticket] -> true
      _ -> false
    end
  end

  # An earlier attempt that already committed the entry is reused, so a retry after an
  # auto-merge or PR error never writes a new head (which would restart the PR's CI).
  # A branch with an open PR gets the new entries appended, not a sibling commit on base.
  defp reuse_or_publish(ctx, branch, contents, build, title) do
    case get(ctx, "git/ref/heads/#{branch}", "landing_watch_quarantine_branch") do
      {:ok, %{"object" => %{"sha" => head}}} ->
        case existing_pull_request(ctx, branch) do
          {:ok, _open} -> append_or_reuse(ctx, branch, head, build, title)
          {:error, :quarantine_pull_request_not_found} -> reuse_if_listed(ctx, branch, head, contents, build, title)
          {:error, _} = error -> error
        end

      {:error, {:github, _, %{status: 404}}} ->
        publish_list_file(ctx, branch, contents, title)

      {:ok, _} ->
        {:error, :invalid_quarantine_git_response}

      {:error, _} = error ->
        error
    end
  end

  defp reuse_if_listed(ctx, branch, head, contents, build, title) do
    case fetch_list_contents(%{ctx | base: branch}) do
      {:ok, existing} ->
        if build.(existing) == {:error, :already_quarantined},
          do: reuse(ctx, head),
          else: publish_list_file(ctx, branch, contents, title)

      {:error, _} = error ->
        error
    end
  end

  defp append_or_reuse(ctx, branch, head, build, title) do
    with {:ok, existing} <- fetch_list_contents(%{ctx | base: branch}),
         {:ok, contents} <- build.(existing),
         {:ok, commit} <- commit_list_file(ctx, branch, contents, title, head) do
      reuse(ctx, commit)
    else
      {:error, :already_quarantined} -> reuse(ctx, head)
      {:error, _} = error -> error
    end
  end

  defp reuse(ctx, head) do
    case get(ctx, "git/ref/heads/#{ctx.base}", "quarantine_pr_base") do
      {:ok, %{"object" => %{"sha" => base_sha}}} -> {:ok, base_sha, head}
      {:ok, _} -> {:error, :invalid_quarantine_git_response}
      {:error, _} = error -> error
    end
  end

  defp branch_name(identity, base) do
    slug =
      identity
      |> module_key()
      |> then(&:crypto.hash(:sha256, &1))
      |> Base.encode16(case: :lower)
      |> binary_part(0, 16)

    {:ok, @branch_prefix <> slug <> "-" <> to_string(base)}
  end

  defp list_contents(ctx) do
    case Keyword.get(ctx.opts, :quarantine_list_fun) do
      fun when is_function(fun, 0) -> fun.()
      _ -> if String.ends_with?(ctx.path, ".txt"), do: fetch_list_contents(ctx), else: fetch_dir_contents(ctx)
    end
  end

  defp fetch_dir_contents(ctx) do
    list = fn -> get(ctx, "contents/#{ctx.path}?ref=#{ctx.base}", "landing_watch_quarantine_contents") end
    QuarantineDir.read(list, &fetch_list_contents(%{ctx | path: &1}))
  end

  defp fetch_list_contents(ctx) do
    case get(ctx, "contents/#{ctx.path}?ref=#{ctx.base}", "landing_watch_quarantine_contents") do
      {:ok, %{"encoding" => "base64", "content" => encoded}} ->
        case Base.decode64(String.replace(encoded, ~r/\s/, "")) do
          {:ok, contents} -> {:ok, contents}
          :error -> {:error, :invalid_quarantine_list_encoding}
        end

      {:ok, _} ->
        {:error, :invalid_quarantine_list}

      # A ticket's file is created by its first entry.
      {:error, {:github, _, %{status: 404}}} ->
        {:ok, ""}

      {:error, _} = error ->
        error
    end
  end

  defp publish_list_file(ctx, branch, contents, title) do
    case get(ctx, "git/ref/heads/#{ctx.base}", "quarantine_pr_base") do
      {:ok, %{"object" => %{"sha" => base_sha}}} ->
        with {:ok, commit} <- commit_list_file(ctx, branch, contents, title, base_sha), do: {:ok, base_sha, commit}

      {:ok, _unexpected} ->
        {:error, :invalid_quarantine_git_response}

      {:error, _} = error ->
        error
    end
  end

  defp commit_list_file(ctx, branch, contents, title, parent) do
    with {:ok, %{"tree" => %{"sha" => base_tree}}} <-
           get(ctx, "git/commits/#{parent}", "quarantine_pr_base_tree"),
         {:ok, %{"sha" => blob}} <-
           write(ctx, :post, "git/blobs", %{"content" => contents, "encoding" => "utf-8"}),
         {:ok, %{"sha" => tree}} <-
           write(ctx, :post, "git/trees", %{
             "base_tree" => base_tree,
             "tree" => [
               %{"path" => ctx.path, "mode" => "100644", "type" => "blob", "sha" => blob}
             ]
           }),
         {:ok, %{"sha" => commit}} <-
           write(ctx, :post, "git/commits", %{
             "message" => title,
             "tree" => tree,
             "parents" => [parent]
           }),
         :ok <- point_branch(ctx, branch, commit) do
      {:ok, commit}
    else
      {:ok, _unexpected} -> {:error, :invalid_quarantine_git_response}
      {:error, _} = error -> error
    end
  end

  # A branch left by an earlier, interrupted attempt is moved to the new commit.
  defp point_branch(ctx, branch, commit) do
    case write(ctx, :post, "git/refs", %{"ref" => "refs/heads/#{branch}", "sha" => commit}) do
      {:ok, _} ->
        :ok

      {:error, {:github, _, %{status: 422}}} ->
        write(ctx, :patch, "git/refs/heads/#{branch}", %{"sha" => commit, "force" => true})
        |> expect_ok()

      {:error, _} = error ->
        error
    end
  end

  defp title([identity]), do: "Quarantine flaky test #{identity}"
  defp title([identity | _] = identities), do: "Quarantine #{length(identities)} flaky tests in #{module_key(identity)}"

  defp pull_request(ctx, branch, identities, ticket, observations, base_sha, commit_sha) do
    body = %{
      "title" => title(identities),
      "head" => branch,
      "base" => ctx.base,
      "body" => body(ctx, identities, ticket, observations, base_sha, commit_sha)
    }

    case write(ctx, :post, "pulls", body) do
      {:ok, pr} -> {:ok, pr}
      {:error, {:github, _, %{status: 422}}} -> existing_pull_request(ctx, branch)
      {:error, _} = error -> error
    end
  end

  defp existing_pull_request(ctx, branch) do
    query = URI.encode_query(%{head: "#{ctx.owner}:#{branch}", state: "open"})

    case get(ctx, "pulls?" <> query, "landing_watch_quarantine_pr") do
      {:ok, [pr | _]} -> {:ok, pr}
      {:ok, _} -> {:error, :quarantine_pull_request_not_found}
      {:error, _} = error -> error
    end
  end

  @doc false
  @spec body(map(), [String.t()], pos_integer(), [map()], String.t(), String.t()) :: String.t()
  def body(ctx, identities, ticket, observations, base_sha, commit_sha) do
    runs =
      observations |> Enum.map(& &1.run_url) |> Enum.uniq() |> Enum.map_join("\n", &"- #{&1}")

    checked_paths = observations |> Enum.flat_map(&Map.get(&1, :checked_paths, [])) |> Enum.uniq() |> Enum.sort()
    checked = Enum.map_join(checked_paths, "\n", &"- `#{&1}`")

    list = ctx.path
    {skip, scope} = skip_scope(identities)

    """
    Refs ##{ticket}

    #### Context

    #{Enum.map_join(identities, ", ", &"`#{&1}`")} failed in base-branch CI, or in two merge groups whose PRs did not touch it, within 24 hours.

    #### TL;DR

    *Skip #{skip} in blocking CI until ##{ticket} fixes it.*

    #### Summary

    - Adds #{if length(identities) == 1, do: "one line", else: "entries"} to `#{list}`#{expiry_description(ctx)}; blocking CI skips #{scope} and the non-blocking quarantine job still runs it nightly.
    - The landing watcher opened this PR. Failed runs:
    #{runs}

    #### Base-commit paths checked

    #{if checked == "", do: "No base-commit path check was used for these observations.", else: checked}

    #### Alternatives

    - Leave the test blocking: every failure drops approved PRs from the merge queue.

    #### Complexity routing

    - Signal: complexity:1
    - Skills used: none (automatic quarantine)
    - Rationale: one generated list entry
    - Adjustment: none

    #### Docs

    - [x] Docs not required

    ## Local tests

    Policy: none
    Tested head: #{commit_sha}
    Base: #{ctx.base} @ #{base_sha}
    Selection: a quarantine-list entry changes no code; CI checks the list format
    - `none` -> not run; the daemon generated this list change
    """
  end

  defp expiry_description(ctx), do: if(browser?(ctx), do: "", else: " through #{Keyword.fetch!(ctx.opts, :quarantine_expires_on)}")

  defp skip_scope([_, _ | _] = identities), do: {"#{length(identities)} flaky tests", "those tests"}
  defp skip_scope([identity]), do: skip_scope(identity)

  defp skip_scope("BrowserSpec :: " <> rest) do
    case Regex.run(~r/\A(.+\.spec\.mjs) :: (.+) :: (\d+)\z/, rest, capture: :all_but_first) do
      [spec, title, line] -> {"`#{title}` at `#{spec}:#{line}`", "that test"}
      _ -> {"the flaky spec file `#{rest}`", "every test in `#{rest}`"}
    end
  end

  defp skip_scope(_identity), do: {"one flaky test", "the test"}

  defp maybe_enable_auto_merge(ctx, pr) do
    if PolicyLanding.managed?(%{rest: pr}, ctx.opts), do: :ok, else: enable_auto_merge(ctx, pr)
  end

  defp enable_auto_merge(ctx, %{"node_id" => id}) when is_binary(id) do
    case Access.github_graphql(request(ctx.opts), ctx.token, @auto_merge, %{"id" => id}, caller: "landing_watch_quarantine_auto_merge") do
      {:ok, %{"data" => %{"enablePullRequestAutoMerge" => %{}}}} -> :ok
      {:ok, _} -> {:error, :quarantine_auto_merge_unconfirmed}
      {:error, _} = error -> error
    end
  end

  defp enable_auto_merge(_ctx, _pr), do: {:error, :quarantine_pull_request_missing_node_id}

  defp get(ctx, path, caller) do
    request(ctx.opts).(%{
      method: :get,
      url: "#{Access.base_url()}/repos/#{ctx.owner}/#{ctx.repo}/#{path}",
      token: ctx.token,
      caller: caller
    })
    |> response()
  end

  defp write(ctx, method, path, body) do
    request(ctx.opts).(%{
      method: method,
      url: "#{Access.base_url()}/repos/#{ctx.owner}/#{ctx.repo}/#{path}",
      token: ctx.token,
      caller: "landing_watch_quarantine_pr",
      body: body
    })
    |> response()
  end

  defp response({:ok, %{status: status, body: body}}) when status in 200..201, do: {:ok, body}

  defp response({:ok, %{status: _} = response}),
    do: {:error, Access.github_status_error(response)}

  defp response({:error, _} = error), do: error

  defp expect_ok({:ok, _}), do: :ok
  defp expect_ok(error), do: error
  defp request(opts), do: Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
end
