defmodule Aiur.Events.Sanitizer do
  alias Aiur.GitHub.AgentMarker
  alias Aiur.SecretRedactor

  @moduledoc """
  Six-layer scrub of GitHub-sourced event payloads before they reach
  any consumer (per-issue log, dashboard panel, agent digest):

    1. **Instruction-carrier stripping** — zero-width / invisible Unicode,
       HTML comments, and large base64 blobs are removed before persistence.
       This is a first line of defense only; least-privilege credentials and
       the human merge gate are the durable controls against irreversible
       effects from hostile text.
    2. **Secret-pattern redaction** — well-known credential prefixes
       (sk-, ghp_, xoxb-, github_pat_, gho_/ghu_/ghs_, AWS access keys,
       generic Stripe / Google API keys, JWT tokens) replaced with
       `[REDACTED:<pattern>]` BEFORE truncation runs, so the redacted
       match never straddles the truncation boundary.
    3. **Truncation** — bound user-content fields so a 50KB commit
       comment doesn't bloat every downstream surface. Commit subjects
       ≤ 200 chars; comment / PR-review bodies ≤ 500 chars; overflow
       trimmed at the nearest codepoint boundary and suffixed with `…`.
    4. **HTML escape** — `<`, `>`, `&`, `"`, `'` escaped to entity refs
       so a comment body containing `</external-content>` can't break
       out of the wrapper the digest renderer adds at presentation
       time.
    5. **Trust flag** — `author_trusted?` boolean added to the payload
       via the `Aiur.Events.TrustClassifier` port (default adapter onto
       the CODEOWNERS trust authority). Events from untrusted authors stay visible to the Executor (log +
       dashboard) but the agent-digest renderer skips them.
    6. **`<external-content>` wrapper** — applied at render time
       (see `Aiur.AgentRunner.render_events_digest/2`); not part of
       this pure module because the wrap is a presentation concern.

  Pure functions; no GenServer state. Callable from any context.

  ## Payload field paths

  GithubFirehose builds payloads with user content at nested paths,
  not as flat top-level fields. The scrubber walks each known path
  and updates in place:

  | Topic family            | Path(s) into payload                  |
  |-------------------------|---------------------------------------|
  | branch.push             | `[:commits, *, "message"]`            |
  | pr.opened / merged / …  | `[:pr, "title"]`, `[:pr, "body"]`    |
  | issue.commented         | `[:comment, "body"]`                 |
  | pr.review_comment       | `[:comment, "body"]`                 |
  | pr.review.posted        | `[:review, "body"]`                  |

  Commit subjects come from `commit["message"]` (GitHub's REST field).
  The first line is treated as the subject and capped at 200 chars;
  the full message is preserved so downstream surfaces can still
  render the body if they want.
  """

  @commit_subject_max 200
  @comment_body_max 500
  @pr_review_body_max 500
  # An issue title/body is the agent's actual task statement, so the caps are
  # far higher than a digest line's: truncating a real ticket to 500 characters
  # would break ordinary work. They are still caps — an attacker must not be
  # able to spend an unbounded share of the agent's context window on prose.
  @issue_title_max 300
  @issue_body_max 16_000
  @invisible_unicode ~r/[\x{00AD}\x{034F}\x{061C}\x{180E}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{206F}\x{FE00}-\x{FE0F}\x{FEFF}\x{E0001}-\x{E007F}\x{E0100}-\x{E01EF}]/u
  @html_comment ~r/<!--.*?(?:-->|$)/s
  @large_base64_candidate ~r/(?:[A-Za-z0-9+\/_-]{4}[\r\n]*){32,}(?:[A-Za-z0-9+\/_-]{2,3}|==|=)?/

  @doc """
  Apply the strip-then-redact-truncate-escape pass over a payload's
  GitHub-sourced user-content fields. Returns the sanitized payload.
  Idempotent.
  """
  @spec scrub(map()) :: map()
  def scrub(payload) when is_map(payload) do
    payload
    |> scrub_commits()
    |> scrub_pr()
    |> scrub_post_deploy_checks()
    |> scrub_comment()
    |> scrub_issue_body_edit()
    |> scrub_review()
    |> scrub_ci_failure()
  end

  def scrub(other), do: other

  @doc """
  Layer-1 strip pass only: remove known hidden-instruction carriers
  (invisible Unicode, HTML comments, large base64 blobs) from a single
  free-text field without redacting, truncating, or HTML-escaping it.

  Used by surfaces that emit user-authored text as data (for example the
  `executor-listen` JSON stream) where escaping would corrupt the payload
  but instruction carriers must still be removed.
  """
  @spec strip_untrusted_text(term()) :: term()
  def strip_untrusted_text(text) when is_binary(text), do: strip_instruction_carriers(text)
  def strip_untrusted_text(other), do: other

  @doc """
  Run the full per-string pipeline (strip instruction carriers → redact
  secrets → truncate → HTML-escape) over one free-text field that came from
  outside the trust boundary.

  This is the same `clean/2` the payload scrubbers use, exposed so surfaces
  that render untrusted text outside an event payload — notably the agent
  prompt built from an issue title/body — cannot grow a second, drifting
  sanitizer. Callers are expected to wrap the result in `<external-content>`
  (see `Aiur.ExternalContent`); the HTML escape is what makes that wrapper
  unbreakable.
  """
  @spec clean_untrusted(String.t(), :commit_subject | :comment_body | :pr_review_body | :issue_title | :issue_body) ::
          String.t()
  def clean_untrusted(text, field)
      when is_binary(text) and field in [:commit_subject, :comment_body, :pr_review_body, :issue_title, :issue_body] do
    clean(text, field)
  end

  @doc """
  Prepare a GitHub-sourced payload for `Aiur.Events.Publisher.publish/3`.

  Applies the full external-content pipeline in this exact order
  (FI-GH-039): stamp `source: :github`, `stamp_aiur_authorship/1`,
  `scrub/1`, `stamp_author_trust(actor: actor)`, `put_comment_message/1`.
  Every GitHub event producer must publish through this single entry point so
  no call site can skip or reorder the injection-safety steps.

  `stamp_aiur_authorship/1` is deliberately ahead of `scrub/1` and must stay
  there: it reads the raw body for a provenance marker that `scrub/1` then
  removes as a hidden-instruction carrier. It only adds a boolean key and
  never alters content, so it changes nothing about the injection-safety
  steps that follow it (#2501).
  """
  @spec github_payload(map(), String.t() | nil) :: map()
  def github_payload(payload, actor) when is_map(payload) do
    payload
    |> Map.put(:source, :github)
    |> stamp_aiur_authorship()
    |> stamp_intake_notice(actor)
    |> scrub()
    |> stamp_author_trust(actor: actor)
    |> put_comment_message()
  end

  defp stamp_intake_notice(%{ticket_input: :comment, comment: %{"body" => body} = comment} = payload, actor) when is_binary(body) do
    if AgentMarker.trusted_intake_notice?(body, actor) do
      payload
      |> Map.put(:ticket_intake_notice?, true)
      |> Map.put(:comment, Map.put(comment, "body", intake_notice_text(comment["html_url"])))
    else
      Map.delete(payload, :ticket_intake_notice?)
    end
  end

  defp stamp_intake_notice(payload, _actor), do: Map.delete(payload, :ticket_intake_notice?)

  defp intake_notice_text(url) do
    text = "A worker updated this ticket through ticket intake."
    if is_binary(url) and Regex.match?(~r{\Ahttps://github\.com/[\w.-]+/[\w.-]+/issues/[0-9]+\x23issuecomment-[0-9]+\z}, url), do: text <> "\n\n" <> url, else: text
  end

  @doc """
  Record whether the comment body carried `Aiur.GitHub.AgentMarker`'s
  provenance marker, **before** `scrub/1` removes it.

  This must run first, and it exists because two correct behaviours collide.
  `strip_instruction_carriers/1` deletes HTML comments as hidden-instruction
  carriers and `truncate/2` caps a comment body at #{@comment_body_max}
  characters — so by the time `Aiur.Events.Publisher` asks "did Aiur write
  this?", the marker it would look for has been erased by Aiur's own safety
  pass. Without this, an agent's own `/aiur` comment arrives unmarked on the
  `Aiur.GitHub.Listeners.CommandScan.Scan` path, reads as human, and republishes with
  `bypass_contamination: true` — the self-loop the marker exists to prevent.

  The flag is an atom key, so it cannot arrive from GitHub: every externally
  sourced payload is decoded JSON with string keys. It is set only from the raw
  body, only here.

  Payloads with no readable comment body are left untouched rather than flagged
  `false`, so the publisher still distinguishes "no comment on this event" from
  "a comment I could not read".
  """
  @spec stamp_aiur_authorship(map()) :: map()
  def stamp_aiur_authorship(%{comment: %{"body" => body}} = payload) when is_binary(body) do
    Map.put(payload, :aiur_authored?, AgentMarker.marked?(body))
  end

  def stamp_aiur_authorship(%{issue_body: body} = payload) when is_binary(body) do
    Map.put(payload, :aiur_authored?, AgentMarker.marked?(body))
  end

  def stamp_aiur_authorship(payload), do: payload

  defp scrub_issue_body_edit(%{issue_body: body} = payload) when is_binary(body) do
    body = clean_untrusted(body, :issue_body)
    payload |> Map.put(:issue_body, body) |> Map.put(:message, "Issue description updated. Current description:\n" <> body)
  end

  defp scrub_issue_body_edit(payload), do: payload

  @doc """
  Promote a sanitized GitHub comment body to the top-level `message`
  field consumed by logs and agent event digests.
  """
  @spec put_comment_message(map()) :: map()
  def put_comment_message(%{comment: %{"body" => body}} = payload) when is_binary(body) do
    Map.put(payload, :message, body)
  end

  def put_comment_message(payload), do: payload

  @doc """
  Add an `author_trusted?` flag to the payload based on whether
  `author` (a GitHub login) is trusted per the configured
  `Aiur.Events.TrustClassifier`. Any classifier failure sets the flag to
  `false`, so the conservative default is "filter out of agent digest".
  """
  @spec stamp_author_trust(map(), keyword()) :: map()
  def stamp_author_trust(payload, opts \\ []) when is_map(payload) do
    author = Map.get(payload, :author) || Keyword.get(opts, :actor)
    trusted? = payload[:ticket_intake_notice?] == true or author_trusted?(author, opts)
    Map.put(payload, :author_trusted?, trusted?)
  end

  defp author_trusted?(nil, _opts), do: false

  defp author_trusted?(author, opts) when is_binary(author) do
    case Keyword.fetch(opts, :trust_fun) do
      {:ok, trust_fun} -> trust_fun.(author)
      :error -> classifier().trusted?(author)
    end
  rescue
    _ -> false
  catch
    :exit, _ -> false
  end

  defp author_trusted?(_, _opts), do: false

  defp classifier, do: Application.get_env(:aiur, Aiur.Events.TrustClassifier)

  defp scrub_commits(%{commits: commits} = payload) when is_list(commits) do
    scrubbed = Enum.map(commits, &scrub_commit/1)
    Map.put(payload, :commits, scrubbed)
  end

  defp scrub_commits(payload), do: payload

  defp scrub_commit(commit) when is_map(commit) do
    case Map.get(commit, "message") do
      message when is_binary(message) ->
        Map.put(commit, "message", clean(message, :commit_subject))

      _ ->
        commit
    end
  end

  defp scrub_commit(other), do: other

  defp scrub_pr(%{pr: pr} = payload) when is_map(pr) do
    pr =
      pr
      |> update_string("title", &clean(&1, :commit_subject))
      |> update_string("body", &clean(&1, :comment_body))

    Map.put(payload, :pr, pr)
  end

  defp scrub_pr(payload), do: payload

  defp scrub_post_deploy_checks(%{post_deploy_checks: checks} = payload) when is_list(checks) do
    checks = checks |> Enum.filter(&is_binary/1) |> Enum.take(20) |> Enum.map(&clean(&1, :issue_body))
    Map.put(payload, :post_deploy_checks, checks)
  end

  defp scrub_post_deploy_checks(payload), do: payload

  defp scrub_comment(%{comment: comment} = payload) when is_map(comment) do
    comment = update_string(comment, "body", &clean(&1, :comment_body))
    Map.put(payload, :comment, comment)
  end

  defp scrub_comment(payload), do: payload

  defp scrub_review(%{review: review} = payload) when is_map(review) do
    review = update_string(review, "body", &clean(&1, :pr_review_body))
    Map.put(payload, :review, review)
  end

  defp scrub_review(payload), do: payload

  defp scrub_ci_failure(%{failure_excerpt: excerpt} = payload) when is_binary(excerpt) do
    payload
    |> Map.put(:failure_excerpt, clean(excerpt, :comment_body))
    |> scrub_ci_checks()
  end

  defp scrub_ci_failure(payload), do: scrub_ci_checks(payload)

  defp scrub_ci_checks(%{checks: checks} = payload) when is_list(checks) do
    Map.put(payload, :checks, Enum.map(checks, &scrub_ci_check/1))
  end

  defp scrub_ci_checks(payload), do: payload

  defp scrub_ci_check(check) when is_map(check) do
    check
    |> update_atom_string(:name, &clean(&1, :commit_subject))
    |> update_atom_string(:excerpt, &clean(&1, :comment_body))
  end

  defp scrub_ci_check(check), do: check

  defp update_string(map, key, fun) do
    case Map.get(map, key) do
      value when is_binary(value) -> Map.put(map, key, fun.(value))
      _ -> map
    end
  end

  defp update_atom_string(map, key, fun) do
    case Map.get(map, key) do
      value when is_binary(value) -> Map.put(map, key, fun.(value))
      _ -> map
    end
  end

  # Single per-string pipeline: coerce to valid UTF-8, strip known
  # hidden-instruction carriers, redact secrets, truncate to the field's
  # cap at a codepoint boundary, then HTML-escape so the rendered digest
  # can safely embed the content inside `<external-content>…</external-content>`
  # without an attacker breaking out via `</external-content>`.
  defp clean(text, field) when is_binary(text) do
    text
    |> ensure_utf8()
    |> strip_instruction_carriers()
    |> redact()
    |> truncate(field)
    |> html_escape()
  end

  # SECURITY INVARIANT — this must stay FIRST in the pipeline.
  #
  # Every stage below it is a regex or `String` operation, and `:re` raises
  # `ArgumentError` on a binary that is not valid UTF-8. An issue title, issue
  # body, or comment carrying a stray `<<255>>` would therefore crash prompt and
  # digest construction for that ticket — a denial of service anyone able to
  # open an issue could trigger, and a way to stop a ticket being worked at all.
  #
  # Coercing here rather than at each call site is deliberate: `clean/2` is the
  # one funnel every untrusted string passes through, so no future caller can
  # forget it. Invalid bytes are reinterpreted as latin1 rather than dropped, so
  # the agent still sees the text and the sanitizer still gets to inspect it.
  defp ensure_utf8(text) do
    if String.valid?(text) do
      text
    else
      case :unicode.characters_to_binary(text, :latin1, :utf8) do
        converted when is_binary(converted) -> converted
        _uncoercible -> String.replace_invalid(text)
      end
    end
  end

  defp redact(text) when is_binary(text), do: SecretRedactor.redact(text)

  defp strip_instruction_carriers(text) do
    text
    |> String.replace(@invisible_unicode, "")
    |> String.replace(@html_comment, "")
    |> String.replace(@large_base64_candidate, &strip_large_base64_candidate/1)
  end

  defp strip_large_base64_candidate(candidate) do
    if base64_blob?(candidate), do: "[STRIPPED:base64]", else: candidate
  end

  # A long run of one alphanumeric character is not a base64 carrier. Require
  # an encoding marker or the case-diverse alphabet expected of an encoded blob
  # before removing it so ordinary long prose and truncation behavior remain
  # intact.
  defp base64_blob?(candidate) do
    normalized = String.replace(candidate, ~r/\s/, "")
    diversity = base64_character_diversity(normalized)
    url_safe_markers = Regex.scan(~r/[-_]/, normalized) |> length()

    base64_encoded?(normalized) and
      (normalized =~ ~r/[+\/=]/ or
         url_safe_markers >= 2 or
         (url_safe_markers == 0 and normalized =~ ~r/[A-Z]/ and normalized =~ ~r/[a-z]/ and diversity >= 12))
  end

  defp base64_character_diversity(candidate), do: candidate |> String.graphemes() |> MapSet.new() |> MapSet.size()

  defp base64_encoded?(candidate) do
    Enum.any?(
      [
        fn -> Base.decode64(candidate) end,
        fn -> Base.decode64(candidate, padding: false) end,
        fn -> Base.url_decode64(candidate) end,
        fn -> Base.url_decode64(candidate, padding: false) end
      ],
      &match?({:ok, _}, &1.())
    )
  end

  defp truncate(text, :commit_subject), do: codepoint_truncate(text, @commit_subject_max)
  defp truncate(text, :comment_body), do: codepoint_truncate(text, @comment_body_max)
  defp truncate(text, :pr_review_body), do: codepoint_truncate(text, @pr_review_body_max)
  defp truncate(text, :issue_title), do: codepoint_truncate(text, @issue_title_max)
  defp truncate(text, :issue_body), do: codepoint_truncate(text, @issue_body_max)

  defp codepoint_truncate(text, max) do
    if String.length(text) > max do
      String.slice(text, 0, max) <> "…"
    else
      text
    end
  end

  defp html_escape(text) do
    text
    |> String.replace("&", "&amp;")
    |> String.replace("<", "&lt;")
    |> String.replace(">", "&gt;")
    |> String.replace("\"", "&quot;")
    |> String.replace("'", "&#39;")
  end
end
