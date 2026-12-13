defmodule Aiur.GitHub.TicketIntakeRequest do
  @moduledoc false

  alias Aiur.GitHub.TicketIntake

  @operations %{"find" => :find, "create" => :create, "update" => :update}
  @repository ~r/\A[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\z/

  @spec decode(map(), String.t()) :: {:ok, TicketIntake.operation(), TicketIntake.proposal(), keyword()} | {:error, {:invalid_field, String.t()}}
  def decode(params, repository) when is_map(params) do
    with {:ok, operation} <- operation(params["operation"]),
         {:ok, title} <- text(params["title"], "title", 256, required: true),
         {:ok, body} <- text(Map.get(params, "body", ""), "body", 60_000),
         {:ok, labels} <- strings(Map.get(params, "labels", []), "labels", 50, 100),
         {:ok, paths} <- strings(Map.get(params, "paths", []), "paths", 100, 512),
         {:ok, receipt} <- optional_text(params["receipt"], "receipt", 1024),
         {:ok, reason} <- optional_text(params["reason"], "reason", 1000),
         {:ok, target} <- target(params["target"], operation) do
      proposal = %{repository: String.downcase(repository), title: String.trim(title), body: body, labels: labels, paths: paths}
      {:ok, operation, proposal, [receipt: receipt, reason: reason, target: target]}
    end
  end

  def decode(_params, _repository), do: invalid("request")

  @doc false
  @spec body_with_paths(String.t(), [String.t()]) :: String.t()
  def body_with_paths(body, []), do: body
  def body_with_paths(body, paths), do: "## Planned paths\n\n" <> Enum.map_join(paths, "\n", &("- `" <> &1 <> "`")) <> "\n\n" <> body

  defp operation(value) do
    case Map.fetch(@operations, value) do
      {:ok, _operation} = accepted -> accepted
      :error -> invalid("operation")
    end
  end

  defp optional_text(nil, _field, _limit), do: {:ok, nil}
  defp optional_text(value, field, limit), do: text(value, field, limit)

  defp text(value, field, limit, opts \\ [])

  defp text(value, field, limit, opts) when is_binary(value) and byte_size(value) <= limit do
    if Keyword.get(opts, :required, false) and String.trim(value) == "", do: invalid(field), else: {:ok, value}
  end

  defp text(_value, field, _limit, _opts), do: invalid(field)

  defp strings(values, field, count, size) when is_list(values) and length(values) <= count do
    if Enum.all?(values, &(is_binary(&1) and byte_size(&1) in 1..size)), do: {:ok, values |> Enum.uniq() |> Enum.sort()}, else: invalid(field)
  end

  defp strings(_values, field, _count, _size), do: invalid(field)

  defp target(%{"repository" => repo, "number" => number}, :update) when is_binary(repo) and is_integer(number) and number > 0 do
    if Regex.match?(@repository, repo), do: {:ok, {String.downcase(repo), number}}, else: invalid("target")
  end

  defp target(_value, :update), do: invalid("target")
  defp target(nil, _operation), do: {:ok, nil}
  defp target(_value, _operation), do: invalid("target")

  defp invalid(field), do: {:error, {:invalid_field, field}}
end
