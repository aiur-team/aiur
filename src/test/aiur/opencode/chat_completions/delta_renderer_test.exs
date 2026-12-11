defmodule Aiur.Opencode.ChatCompletions.DeltaRendererTest do
  use ExUnit.Case, async: true

  alias Aiur.Codex.Transcript
  alias Aiur.Opencode.ChatCompletions.DeltaRenderer

  describe "format_delta/2" do
    test ":command renders as a blockquote with inline-code body" do
      # Wrapping the command body in backticks lets glamour apply
      # the theme's `markdownCode` color (darkStep11 grey)
      # independently from blockquote bar color (BlockQuote only
      # colors the bar, not the text inside). The `$ ` prefix
      # stays OUTSIDE the code span so it renders in default
      # color, not as code.
      out = DeltaRenderer.format_delta(:command, "git status --short")
      assert out == "\n> $ `git status --short`\n"
    end

    test ":command with multi-line body falls back to bar-only blockquote" do
      # Inline code spans don't wrap across newlines, so heredoc-style
      # multi-line commands can't ride the inline-code dim path. The
      # bar-on-every-line treatment via Style.dim keeps them visually
      # grouped even if their text doesn't carry the inline-code color.
      heredoc = "gh issue comment 101 --body-file - <<'EOF'\nfirst\nsecond\nEOF"
      out = DeltaRenderer.format_delta(:command, heredoc)

      assert String.starts_with?(out, "\n> $ gh issue comment")
      assert String.contains?(out, "\n> first\n")
      assert String.contains?(out, "\n> second\n")
      assert String.contains?(out, "\n> EOF\n")
    end

    test ":command with backticks in body falls back to bar-only blockquote" do
      # Real-world case: `gh issue comment 99 --body $'…```text…'`
      # carries literal backticks inside a `$'...'` heredoc. Wrapping
      # such a body in inline-code would close the span mid-content
      # and the rest renders in normal-color, breaking the dim
      # styling halfway through. Detect backticks and route to the
      # bar-only blockquote where Style.dim handles them safely.
      body = ~s(gh issue comment 99 --body $'```text\\nfoo\\n```')
      out = DeltaRenderer.format_delta(:command, body)

      # The bar-only path doesn't wrap with `> $ \`…\`` syntax —
      # check the absence of that specific pattern. Backticks
      # in the body itself are allowed to pass through as text.
      refute String.starts_with?(out, "\n> $ `"),
             "must not wrap backtick-containing body in inline code"

      assert String.contains?(out, "> $ gh issue comment 99")
    end

    test ":command normalizes literal `\\n` to real newlines so heredocs render multi-row" do
      # When codex's transcript captures a `$'…\\n…'` heredoc, the
      # command string contains a literal backslash-n pair rather
      # than a real newline. The bridge converts those so the chat
      # pane shows the heredoc body on multiple rows instead of
      # printing the escape glyphs.
      body = "gh issue comment 99 --body $'## Header\\nfirst line\\nsecond'"
      out = DeltaRenderer.format_delta(:command, body)

      refute String.contains?(out, "\\n"), "literal `\\n` should be converted to real newlines"
      assert String.contains?(out, "first line")
      assert String.contains?(out, "second")
    end

    test ":tool with 'edit <path>' body renders as a file-edit blockquote with inline-code path" do
      out = DeltaRenderer.format_delta(:tool, "edit lib/foo.ex")
      assert out == "\n> ✏️  `edit lib/foo.ex`\n"
    end

    test ":tool 'edit' with a diff payload appends a ```diff fenced block" do
      # R4: when the codex transcript carries the file-change diff
      # (Aiur.Codex.Transcript.build_tool_payload/2 stuffs it in
      # `payload.output`), the bridge surfaces the diff hunks as a
      # fenced `diff` block so glamour renders +/- with color.
      diff = """
      @@ -1,3 +1,4 @@
       hello
      -world
      +world!
      +new line
      """

      event = %{
        role: :tool,
        body: "edit lib/foo.ex",
        payload: %{tool: "edit", output: diff}
      }

      out = DeltaRenderer.format_delta(:tool, "edit lib/foo.ex", event)

      assert String.starts_with?(out, "\n> ✏️  `edit lib/foo.ex`\n")
      assert out =~ "```diff"
      assert out =~ "+world!"
      assert out =~ "-world"
    end

    test ":tool 'edit' without a diff payload falls back to summary-only" do
      out = DeltaRenderer.format_delta(:tool, "edit lib/foo.ex", %{})
      # Emoji + space stays outside the code span; only the file
      # path + verb ride inline code so glamour can paint them dim.
      assert out == "\n> ✏️  `edit lib/foo.ex`\n"
    end

    test ":tool 'edit' with whole-file content (no diff markers) gets + prefixes" do
      # When codex creates a new file or whole-file-replaces, it
      # emits the full new content without `@@`/`+`/`-` markers.
      # The bridge prefixes every line with `+ ` so glamour's
      # ```diff renderer paints them green.
      new_file = """
      defmodule Hello do
        def world, do: :ok
      end
      """

      event = %{
        role: :tool,
        body: "edit lib/hello.ex",
        payload: %{tool: "edit", output: new_file}
      }

      out = DeltaRenderer.format_delta(:tool, "edit lib/hello.ex", event)

      assert out =~ "```diff"
      assert out =~ "+ defmodule Hello do"
      assert out =~ "+   def world, do: :ok"
      assert out =~ "+ end"
    end

    test ":tool with 'read <path>' body renders as a file-read blockquote" do
      out = DeltaRenderer.format_delta(:tool, "read lib/foo.ex")
      assert out == "\n> 📖 `read lib/foo.ex`\n"
    end

    test ":tool with a non-file-op title falls back to a dim inline-code blockquote" do
      out = DeltaRenderer.format_delta(:tool, "emit_alert")
      assert out == "\n> → `emit_alert`\n"
    end

    test ":reasoning renders as markdown italic" do
      out = DeltaRenderer.format_delta(:reasoning, "thinking…")
      assert out == "\n_thinking…_\n"
    end

    test ":alert renders as a blockquote with bell emoji" do
      out = DeltaRenderer.format_delta(:alert, "awaiting approval")
      assert out == "\n> 🔔 awaiting approval\n"
    end

    test "unknown role passes the body through unchanged" do
      assert DeltaRenderer.format_delta(:assistant, "hi") == "hi"
    end
  end

  describe "transcript_delta/2" do
    test "a remote-origin :user event drops — never streams as an assistant delta" do
      # Rendering the Remote Control message inline in the assistant SSE
      # made it read as agent speech. It must drop here and instead be
      # persisted as a genuine user-role message by SessionWriter.
      event = %{role: :user, body: "hi from the Remote Control app", payload: %{origin: :remote}}

      assert DeltaRenderer.transcript_delta(event, nil) == :drop
      assert DeltaRenderer.transcript_delta(event, :assistant) == :drop
    end

    test "an opencode-origin :user event (no remote payload) also drops" do
      assert DeltaRenderer.transcript_delta(%{role: :user, body: "typed locally", payload: nil}, :assistant) ==
               :drop
    end

    test "an :assistant event streams its body verbatim as a delta" do
      assert DeltaRenderer.transcript_delta(%{role: :assistant, body: "hello"}, nil) ==
               {:delta, "hello", :assistant}
    end

    test "a :command event streams as a dim blockquote delta" do
      assert DeltaRenderer.transcript_delta(%{role: :command, body: "ls"}, nil) ==
               {:delta, "\n> $ `ls`\n", :command}
    end
  end

  describe "bar_connector/2" do
    # When two consecutive blockquote-rendered chunks are emitted to
    # opencode-attach, the blank line BETWEEN them needs a `> ` prefix
    # too — otherwise glamour breaks the vertical bar and renders two
    # separate blockquotes with a gap. `bar_connector/2` returns a
    # short pre-chunk string that bridges the bar; the empty case
    # returns "" so non-adjacent (prose-then-blockquote, etc.)
    # transitions stay clean.
    test "bridges blockquote→blockquote with a connector that paints the bar on the blank line" do
      out = DeltaRenderer.bar_connector(:command, :command)
      # Concatenated with the next chunk's leading `\n> $ body\n`, this
      # produces `... \n> $ body1\n> \n> $ body2\n` — one continuous
      # blockquote with an empty bar line between the commands.
      assert out == "> "
    end

    test "all blockquote-style role pairs get the connector" do
      blockquote_roles = [:command, :tool, :system, :alert, :event_debug]

      for prev <- blockquote_roles, curr <- blockquote_roles do
        assert DeltaRenderer.bar_connector(prev, curr) == "> ",
               "expected blockquote connector for #{inspect(prev)} → #{inspect(curr)}"
      end
    end

    test "blockquote → prose adds a blank-line connector to terminate the blockquote" do
      # Without an extra newline, markdown's lazy-continuation rule
      # pulls the prose line into the previous blockquote, so the
      # agent's reply gets the `>` bar treatment by mistake.
      assert DeltaRenderer.bar_connector(:command, :assistant) == "\n"
      assert DeltaRenderer.bar_connector(:tool, :reasoning) == "\n"
    end

    test "prose → blockquote returns no connector (no bar yet to extend)" do
      assert DeltaRenderer.bar_connector(:assistant, :command) == ""
      assert DeltaRenderer.bar_connector(:reasoning, :tool) == ""
    end

    test "nil previous (first chunk of the turn) never adds a connector" do
      assert DeltaRenderer.bar_connector(nil, :command) == ""
      assert DeltaRenderer.bar_connector(nil, :assistant) == ""
    end
  end

  describe "track_stream/2 (#2857)" do
    defp codex_delta(id, text), do: %{payload: %{"method" => "item/agentMessage/delta", "params" => %{"itemId" => id, "delta" => text}}}

    defp codex_completed(id, text),
      do: %{payload: %{"method" => "item/completed", "params" => %{"item" => %{"type" => "agentMessage", "id" => id, "text" => text}}}}

    # Feed real Codex notifications through the transcript extractor and the
    # stream tracker, then concatenate what the chat pane would receive.
    defp rendered(messages) do
      {chunks, _streamed} =
        Enum.map_reduce(messages, %{}, fn message, streamed ->
          {:ok, event} = Transcript.extract(message, "turn-1")
          {event, streamed} = DeltaRenderer.track_stream(event, streamed)

          case DeltaRenderer.transcript_delta(event, :assistant) do
            {:delta, delta, _role} -> {delta, streamed}
            :drop -> {"", streamed}
          end
        end)

      Enum.join(chunks)
    end

    test "deltas followed by their completed snapshot render the response once" do
      messages = [
        codex_delta("msg_1", "accept"),
        codex_delta("msg_1", "ance"),
        codex_delta("msg_1", " received"),
        codex_completed("msg_1", "acceptance received")
      ]

      assert rendered(messages) == "acceptance received"
    end

    test "a completion with no preceding deltas still renders in full" do
      assert rendered([codex_completed("msg_2", "acceptance received")]) == "acceptance received"
    end

    test "a completion longer than its deltas streams only the remainder" do
      assert rendered([codex_delta("msg_3", "accept"), codex_completed("msg_3", "acceptance received")]) == "acceptance received"
    end
  end
end
