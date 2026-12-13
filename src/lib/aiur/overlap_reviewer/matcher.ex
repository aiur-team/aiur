defmodule Aiur.OverlapReviewer.Matcher do
  @moduledoc "Compares planned work using titles and explicit references in tracker descriptions."

  alias Aiur.SecretRedactor

  @title_noise ~w(a an the of on to for from and or by with in add fix update implement make change support)
  @file_pattern ~r"(?<![\w/:.-])(?:[\w.-]+/)+[\w.-]+\.[a-zA-Z][a-zA-Z0-9]{0,9}\b"
  @listed_path_pattern ~r"(?m)^\s*[-*]\s+`((?:[\w.-]+/)*[\w.-]+)`(?:\s|$)"
  @symbol_pattern ~r"(?<![\w./])(?:[A-Z]\w*\.)+[a-z_]\w*[!?]?(?:/\d+)?|(?<![\w./])[a-z_]\w*[!?]?/\d+\b"
  @empty_evidence %{title_terms: [], files: [], symbols: []}
  @scope_types ~w(game feature lane)
  @intake_policy Path.expand("../../../priv/ticket_intake_policy.json", __DIR__)
  @external_resource Path.relative_to(@intake_policy, File.cwd!(), force: true)
  @creation_match @intake_policy |> File.read!() |> Jason.decode!() |> Map.fetch!("creationMatch")

  @type kind :: :issue | :open_pr | :merged_pr
  @type document :: %{
          optional(:body_terms) => MapSet.t(String.t()),
          optional(:feature_ticket_numbers) => [pos_integer()],
          optional(:head_sha) => String.t() | nil,
          optional(:scope) => %{optional(String.t()) => [String.t()]},
          required(:kind) => kind(),
          required(:number) => non_neg_integer(),
          required(:ticket_numbers) => [pos_integer()],
          required(:title_terms) => MapSet.t(String.t()),
          required(:files) => MapSet.t(String.t()),
          required(:symbols) => MapSet.t(String.t())
        }
  @type evidence :: %{
          optional(:body_terms) => [String.t()],
          required(:title_terms) => [String.t()],
          required(:files) => [String.t()],
          required(:symbols) => [String.t()]
        }
  @type verdict :: %{action: :build | :extend | :fold, target: document() | nil, evidence: evidence()}
  @type overlap :: %{left: document(), right: document(), features: [String.t()], scope: :within | :across, evidence: evidence()}

  @spec document(kind(), non_neg_integer(), String.t() | nil, String.t() | nil, [pos_integer()]) :: document()
  def document(kind, number, title, body, ticket_numbers \\ []) do
    title = bounded_text(title, 500)
    body = bounded_text(body, 16_000)
    text = title <> "\n" <> body

    %{
      kind: kind,
      number: number,
      ticket_numbers: if(kind == :issue and number > 0, do: [number], else: Enum.uniq(ticket_numbers)),
      title_terms: title_terms(title),
      files: MapSet.union(references(@file_pattern, text), listed_paths(text)),
      symbols: references(@symbol_pattern, text)
    }
  end

  @doc "Adds the explicit game, feature, and lane scope labels to an overlap document."
  @spec with_scope(document(), [String.t()]) :: document()
  def with_scope(document, labels) do
    scopes =
      for label <- labels,
          [type, value] <- [String.split(String.downcase(label), ":", parts: 2)],
          type in ~w(game feature lane area build-lane),
          value != "",
          do: {if(type in ~w(area build-lane), do: "lane", else: type), value}

    Map.put(document, :scope, Enum.group_by(scopes, &elem(&1, 0), &elem(&1, 1)))
  end

  @doc "Keeps the text of a ticket description available as a creation-match signal."
  @spec creation_document(non_neg_integer(), String.t(), String.t() | nil) :: document()
  def creation_document(number, title, body) do
    Map.put(document(:issue, number, title, body), :body_terms, body |> bounded_text(4_000) |> title_terms())
  end

  @doc "Returns matching tickets for an unfiled proposal in the reviewer's usual rank order."
  @spec find(String.t(), String.t(), [String.t()], [document()]) :: [{document(), evidence()}]
  def find(title, body, paths, corpus) do
    subject = creation_document(0, title, body)
    subject = %{subject | files: MapSet.union(subject.files, MapSet.new(paths))}

    corpus
    |> Enum.flat_map(&matches(subject, &1))
    |> Enum.sort_by(&rank/1, :desc)
    |> Enum.map(fn {target, evidence, _strength} -> {target, evidence} end)
  end

  @spec review(document(), [document()]) :: verdict()
  def review(subject, corpus) do
    corpus
    |> Stream.filter(&same_scope?(subject, &1))
    |> Stream.flat_map(&matches(subject, &1))
    |> Enum.max_by(&rank/1, fn -> nil end)
    |> case do
      nil -> %{action: :build, target: nil, evidence: @empty_evidence}
      {target, evidence, _strength} -> %{action: if(target.kind == :open_pr, do: :extend, else: :fold), target: target, evidence: evidence}
    end
  end

  defp same_scope?(left, right) do
    left = Map.get(left, :scope, %{})
    right = Map.get(right, :scope, %{})

    # A broad lane must never override a more specific scope.
    case Enum.find(@scope_types, &(Map.has_key?(left, &1) or Map.has_key?(right, &1))) do
      nil -> true
      type -> Enum.any?(Map.get(left, type, []), &(&1 in Map.get(right, type, [])))
    end
  end

  @spec feature_scan([document()], %{optional(pos_integer()) => [String.t()]}) :: [overlap()]
  def feature_scan(documents, memberships) do
    members =
      for document <- documents,
          document.kind != :merged_pr,
          features = features(document, memberships),
          features != [],
          do: {document.number, {document, features}}

    by_number = Map.new(members)
    index = Enum.reduce(members, %{}, &index_member/2)

    members
    |> Enum.flat_map(&feature_matches(&1, index, by_number))
    |> Enum.sort_by(&{&1.left.number, &1.right.number})
  end

  defp features(document, memberships) do
    Map.get(document, :feature_ticket_numbers, document.ticket_numbers)
    |> Enum.flat_map(&Map.get(memberships, &1, []))
    |> Enum.uniq()
    |> Enum.sort()
  end

  defp index_member({number, {document, _features}}, index) do
    Enum.reduce(keys(document), index, fn term, acc ->
      Map.update(acc, term, [number], &[number | &1])
    end)
  end

  defp feature_matches({number, {document, features}}, index, by_number) do
    # A match needs a shared title term or symbol. Compare those neighbors rather than scanning the entire backlog for each ticket.
    neighbors = document |> keys() |> Enum.flat_map(&Map.get(index, &1, [])) |> MapSet.new()

    for other_number <- neighbors,
        other_number > number,
        {other, other_features} = Map.fetch!(by_number, other_number),
        {target, evidence, _strength} <- matches(document, other) do
      all_features = Enum.sort(Enum.uniq(features ++ other_features))
      scope = if length(all_features) == 1, do: :within, else: :across
      %{left: document, right: target, features: all_features, scope: scope, evidence: evidence}
    end
  end

  defp keys(document), do: MapSet.union(document.title_terms, document.symbols)

  defp matches(left, right) do
    with false <- same_work_item?(left, right),
         {title_overlap, ratio} = title_match(left, right),
         evidence = %{title_terms: title_overlap, files: shared(left.files, right.files), symbols: shared(left.symbols, right.symbols)},
         {evidence, creation_strength} = creation_evidence(left, right, evidence),
         strength when strength > 0 <- max(strength(evidence, ratio), creation_strength) do
      [{right, evidence, strength}]
    else
      _ -> []
    end
  end

  defp creation_evidence(%{body_terms: left}, %{body_terms: right}, evidence) do
    terms = shared(left, right)
    ratio = ratio(length(terms), left, right)
    {Map.put(evidence, :body_terms, terms), creation_strength(evidence.files, terms, ratio)}
  end

  defp creation_evidence(_left, _right, evidence), do: {evidence, 0}

  defp creation_strength(files, terms, ratio) do
    Enum.find_value(@creation_match, 0, fn rule ->
      if length(files) >= rule["files"] and length(terms) >= rule["bodyTerms"] and ratio >= rule["bodyRatio"], do: rule["strength"]
    end)
  end

  defp same_work_item?(left, right) do
    left.number == right.number or Enum.any?(left.ticket_numbers, &(&1 in right.ticket_numbers))
  end

  defp title_match(left, right) do
    title_overlap = shared(left.title_terms, right.title_terms)
    {title_overlap, ratio(length(title_overlap), left.title_terms, right.title_terms)}
  end

  defp ratio(shared_count, left, right) do
    total = MapSet.size(left) + MapSet.size(right)
    if total == 0, do: 0, else: 2 * shared_count / total
  end

  defp strength(%{title_terms: [_, _ | _]}, 1.0), do: 4
  defp strength(%{title_terms: [_, _, _ | _]}, ratio) when ratio >= 0.8, do: 3
  defp strength(%{files: [_ | _], symbols: [_ | _]}, _ratio), do: 2
  defp strength(%{title_terms: [_, _ | _], symbols: [_ | _]}, ratio) when ratio >= 0.50, do: 2
  defp strength(%{title_terms: [_, _ | _], files: [_, _ | _]}, ratio) when ratio >= 0.50, do: 1
  defp strength(_evidence, _ratio), do: 0

  defp rank({target, evidence, strength}) do
    # Prefer live code for equivalent matches and break ties in stable number order.
    kind = %{open_pr: 2, merged_pr: 1, issue: 0}
    {strength, kind[target.kind], length(evidence.files) + length(evidence.symbols), -target.number}
  end

  defp title_terms(title) do
    title
    |> String.downcase()
    |> String.split(~r/[^a-z0-9]+/, trim: true)
    |> Enum.reject(&(byte_size(&1) < 3 or byte_size(&1) > 60 or &1 in @title_noise or Regex.match?(~r/^\d+$/, &1)))
    |> MapSet.new()
  end

  defp references(pattern, text) do
    pattern
    |> Regex.scan(text)
    |> Enum.map(&hd/1)
    |> Enum.filter(&(byte_size(&1) <= 160))
    |> MapSet.new()
  end

  defp listed_paths(text) do
    @listed_path_pattern
    |> Regex.scan(text, capture: :all_but_first)
    |> Enum.map(&hd/1)
    |> Enum.filter(&(byte_size(&1) <= 160))
    |> MapSet.new()
  end

  defp bounded_text(value, max) when is_binary(value), do: value |> String.slice(0, max) |> SecretRedactor.redact()
  defp bounded_text(_value, _max), do: ""

  defp shared(left, right), do: left |> MapSet.intersection(right) |> Enum.sort()
end
