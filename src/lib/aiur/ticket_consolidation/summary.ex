defmodule Aiur.TicketConsolidation.Summary do
  @moduledoc false

  alias Aiur.SecretRedactor

  @requirements_limit 6_000
  @link_limit 50

  @spec marker(String.t()) :: String.t()
  def marker(duplicate), do: "<!-- aiur-consolidated:#{duplicate} -->"

  @doc "The survivor's note. Comments are linked, not copied, so their authorship is not lost."
  @spec build(map(), [map()], keyword()) :: String.t()
  def build(duplicate, decisions, opts) do
    """
    #{marker(duplicate.id)}
    **Consolidated duplicate ##{duplicate.id}**: #{safe(duplicate.issue.title)}

    Confirmed by #{safe(Keyword.get(opts, :by, "operator"))}: #{safe(opts[:reason])}

    ### Requirements from ##{duplicate.id}
    #{quoted(duplicate.issue.description)}

    ### Comments
    #{list(Enum.map(duplicate.comments, &comment/1))}

    ### Decisions
    #{list(Enum.map(decisions, &decision/1))}

    ### Pull requests
    #{list(Enum.map(duplicate.pulls, &"##{&1.number} (#{&1.state})"))}
    """
  end

  defp comment(comment), do: "#{comment["html_url"]} by `#{get_in(comment, ["user", "login"]) || "unknown"}`"

  defp decision(decision) do
    status = if decision.answer, do: "answered", else: to_string(decision.decision_status)
    "#{safe(String.slice(decision.question, 0, 160))} (#{status}; `aiur command #{decision.decision_id}`)"
  end

  defp list([]), do: "None."

  defp list(items) do
    {shown, rest} = Enum.split(items, @link_limit)
    more = if rest == [], do: [], else: ["#{length(rest)} more on the closed ticket."]
    Enum.map_join(shown ++ more, "\n", &"- #{&1}")
  end

  defp quoted(body) when is_binary(body) and body != "" do
    # Redact first: a cut through a secret would leave a prefix the redactor no longer matches.
    text = safe(body)
    cut = if String.length(text) > @requirements_limit, do: "\n(truncated; read the closed ticket for the rest)", else: ""

    (String.slice(text, 0, @requirements_limit) <> cut)
    |> String.split(~r/\r\n|\r|\n/)
    |> Enum.map_join("\n", &"> #{&1}")
  end

  defp quoted(_body), do: "No description."

  # Copied text must not ping people, carry hidden markers or repeat secrets.
  defp safe(text) do
    text
    |> to_string()
    |> SecretRedactor.redact()
    |> String.replace("<!--", "&lt;!--")
    |> String.replace(~r/@(?=\w)/, "@​")
  end
end
