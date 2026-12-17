defmodule Aiur.CodingAgent.AnswerTurnProvider do
  @moduledoc """
  Resolves `answer_turn_route` to a toolless provider call and its token prices.

  The route uses the `agent.priority` grammar (`<backend>:<model>`) and the
  backend's existing OpenAI-compatible credentials. Prices come from the
  built-in price table; where a model has several windows or tiers the highest
  current rate is used, so the budget fence can never under-price a turn.
  """

  alias Aiur.CodingAgent.Routing
  alias Aiur.Config.RoutingValue
  alias Aiur.OpenAICompat.{Config, Transport}
  alias Aiur.Usage.PriceTable

  @type t :: %{model: String.t(), prices: map(), complete: ([map()], pos_integer() -> {:ok, map()} | {:error, term()})}

  @spec resolve(keyword()) :: {:ok, t()} | {:error, atom()}
  def resolve(opts) do
    case Keyword.get(opts, :provider) do
      nil -> configured(Keyword.get_lazy(opts, :route, &route/0), Keyword.get(opts, :credential_opts, []))
      provider when is_function(provider, 0) -> provider.()
    end
  end

  defp configured(route, credential_opts) when is_binary(route) and route != "" do
    case Routing.route_price_identity(route) do
      %{provider: family, model: model} when family != nil and is_binary(model) -> priced(RoutingValue.routing_backend(route), family, model, credential_opts)
      _unpriceable -> {:error, :answer_turn_route_invalid}
    end
  end

  defp configured(_route, _credential_opts), do: {:error, :answer_turn_route_unset}

  defp priced(backend, family, model, credential_opts) do
    with {:ok, prices} <- prices(family, model),
         {:ok, config} <- credentials([backend: backend, model: model] ++ credential_opts) do
      {:ok, %{model: model, prices: prices, complete: &Transport.complete_once(config, &1, &2)}}
    end
  end

  defp credentials(opts) do
    case Config.resolve(opts) do
      {:ok, config} -> {:ok, config}
      {:error, _reason} -> {:error, :answer_turn_provider_unavailable}
    end
  end

  defp prices(family, model) do
    {:ok, %{entries: entries}} = PriceTable.default()
    today = Date.utc_today()
    rows = Enum.filter(entries, &(&1.provider == family and &1.resolved_model == model and &1.currency == "USD" and Date.compare(&1.effective_date, today) != :gt))

    with {:ok, input, unit} <- rate(rows, :input),
         {:ok, output, ^unit} <- rate(rows, :output) do
      {:ok, %{"input" => input, "output" => output, "token_unit" => unit}}
    else
      _missing -> {:error, :answer_turn_unpriced}
    end
  end

  defp rate(rows, dimension) do
    case Enum.filter(rows, &(&1.token_dimension == dimension)) do
      [] ->
        :error

      matching ->
        latest = matching |> Enum.map(& &1.effective_date) |> Enum.max(Date)
        current = Enum.filter(matching, &(&1.effective_date == latest))
        top = Enum.max_by(current, & &1.price, Decimal)
        {:ok, Decimal.to_string(top.price, :normal), top.token_unit}
    end
  end

  defp route do
    Aiur.Config.settings!().answer_turn_route
  rescue
    _error -> nil
  end
end
