defmodule Aiur.LandingWatch.QuarantineDir do
  @moduledoc """
  The quarantine lists are directories with one `<ticket>.txt` file per owner ticket, so two
  pull requests that quarantine or lift different tickets never conflict.
  """

  @test_dir "src/test/quarantine.d"
  @browser_dir "src/browser/quarantine.d"

  @spec test_dir() :: String.t()
  def test_dir, do: @test_dir

  @spec browser_dir() :: String.t()
  def browser_dir, do: @browser_dir

  @spec dirs() :: [String.t()]
  def dirs, do: [@test_dir, @browser_dir]

  @spec ticket_path(String.t(), pos_integer()) :: String.t()
  def ticket_path(dir, ticket), do: "#{dir}/#{ticket}.txt"

  @doc "Whether a repository path is a quarantine ticket file."
  @spec list_file?(String.t()) :: boolean()
  def list_file?(path), do: Regex.match?(~r{\Asrc/(?:test|browser)/quarantine\.d/[1-9][0-9]*\.txt\z}, path)

  @doc "Tickets named by a GitHub contents listing of a quarantine directory."
  @spec tickets([map()]) :: [pos_integer()]
  def tickets(listing) do
    for %{"name" => name} <- listing,
        [_, number] <- [Regex.run(~r/\A([1-9][0-9]*)\.txt\z/, name)],
        do: String.to_integer(number)
  end

  @doc """
  Concatenates every ticket file of a directory. `list` returns the GitHub contents listing and
  `read` one file's text; a missing directory lists nothing.
  """
  @spec read((-> {:ok, term()} | {:error, term()}), (String.t() -> {:ok, String.t()} | {:error, term()})) ::
          {:ok, String.t()} | {:error, term()}
  def read(list, read) do
    case list.() do
      {:ok, listing} when is_list(listing) ->
        listing
        |> Enum.filter(&(is_binary(&1["path"]) and list_file?(&1["path"])))
        |> Enum.reduce_while({:ok, ""}, &append_file(&1, &2, read))

      {:ok, _} ->
        {:error, :invalid_quarantine_list}

      {:error, {:github, _, %{status: 404}}} ->
        {:ok, ""}

      {:error, _} = error ->
        error
    end
  end

  defp append_file(%{"path" => path}, {:ok, acc}, read) do
    case read.(path) do
      {:ok, contents} -> {:cont, {:ok, acc <> String.trim_trailing(contents, "\n") <> "\n"}}
      {:error, _} = error -> {:halt, error}
    end
  end
end
