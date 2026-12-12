defmodule AiurWeb.Build.FeatureImages do
  @moduledoc """
  Imagery for the build home's feature rows: the image media on Commands raised by a feature's tickets.

  A design review or verification Command carries the mock, prototype or screenshot a ticket
  produced, so the newest image wins the row. Each URL is the dashboard's Command media route,
  which re-checks the attachment belongs to that Command on every read.
  """

  alias Aiur.Commands.Media
  alias Aiur.DecisionStore
  alias AiurWeb.EndpointConfig

  @kinds [:image, :animated_image, "image", "animated_image"]
  @limit 6

  @doc "Reads the Command store once; `:unavailable` when it cannot answer, so a row never claims no imagery it did not see."
  @spec decisions() :: [map()] | :unavailable
  def decisions do
    (EndpointConfig.get(:build_feature_decisions_fun) || fn -> DecisionStore.list() end).()
  rescue
    _error -> :unavailable
  catch
    :exit, _reason -> :unavailable
  end

  @doc "Up to #{@limit} images, newest first, from Commands on the given issue numbers; nil when the store was unavailable."
  @spec for_issues([map()] | :unavailable, [integer()]) :: [map()] | nil
  def for_issues(:unavailable, _numbers), do: nil

  def for_issues(decisions, numbers) do
    wanted = MapSet.new(numbers, &Integer.to_string/1)

    decisions
    |> Enum.filter(&MapSet.member?(wanted, Map.get(&1.ticket || %{}, :identifier)))
    |> Enum.sort_by(& &1.created_at, {:desc, DateTime})
    |> Enum.flat_map(fn decision ->
      for item <- Media.all_items(decision), Media.fetch_field(item, :kind) in @kinds, id = Media.fetch_field(item, :attachment_id), is_binary(id) do
        %{
          url: "/commands/#{URI.encode_www_form(decision.decision_id)}/media/#{URI.encode_www_form(id)}",
          alt: Media.fetch_field(item, :alt_text) || Media.fetch_field(item, :caption),
          ticket: decision.ticket.identifier,
          at: DateTime.to_unix(decision.created_at, :millisecond)
        }
      end
    end)
    |> Enum.uniq_by(& &1.url)
    |> Enum.take(@limit)
  end
end
