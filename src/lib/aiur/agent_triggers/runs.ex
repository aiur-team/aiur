defmodule Aiur.AgentTriggers.Runs do
  @moduledoc false

  alias Aiur.JsonStore

  @spec submit(Path.t(), map(), map(), integer(), (map(), String.t() -> term())) :: :ok | {:error, term()}
  def submit(root, %{"id" => id, "occurrence" => [_, slot]} = plan, definition, now, start) do
    with {:ok, nil} <- JsonStore.read(path(root, "completed", id)),
         {:ok, nil} <- JsonStore.read(path(root, "pending", id)) do
      run = Map.merge(plan, %{"request" => request(definition, plan), "lookup_since" => lookup_since(slot, now)})

      with :ok <- JsonStore.write(path(root, "pending", id), run, mode: 0o600) do
        launch(root, run, start)
      end
    else
      {:ok, %{} = _run} -> :ok
      error -> error
    end
  end

  @spec retry(Path.t(), map(), (map(), String.t() -> term())) :: :ok | {:error, term()}
  def retry(root, definitions, start) do
    case File.ls(Path.join(root, "pending")) do
      {:ok, files} -> Enum.reduce(files, :ok, &retry_file(root, &1, definitions, start, &2))
      {:error, :enoent} -> :ok
      error -> error
    end
  end

  defp retry_file(root, file, definitions, start, previous) do
    with true <- String.ends_with?(file, ".json"),
         {:ok, %{"name" => name} = run} <- JsonStore.read(Path.join([root, "pending", file])),
         true <- Map.has_key?(definitions, name),
         :ok <- launch(root, run, start) do
      previous
    else
      {:error, _reason} = error -> error
      _skipped -> previous
    end
  end

  defp launch(root, %{"id" => id, "request" => request} = run, start) do
    done = path(root, "completed", id)

    with {:ok, receipt} <- JsonStore.read(done),
         :ok <- finish(receipt, done, run, request, start) do
      File.rm(path(root, "pending", id))
    end
  end

  defp finish(%{}, _path, _run, _request, _start), do: :ok

  defp finish(nil, path, run, request, start) do
    with {:ok, result} <- start.(request, run["lookup_since"]) do
      receipt = run |> Map.delete("request") |> Map.merge(receipt_fields(result)) |> Map.put("started_at", DateTime.to_iso8601(DateTime.utc_now()))
      JsonStore.write(path, receipt, mode: 0o600)
    end
  end

  defp receipt_fields(%{ticket: ticket, url: url}), do: %{"ticket" => ticket, "url" => url}
  defp receipt_fields(%{report: path}), do: %{"report" => path}

  defp lookup_since(slot, _now) when is_integer(slot), do: lookup_since(nil, slot)

  # GitHub filters the list by update time. Include the boundary second and allow for clock skew.
  defp lookup_since(_event_id, now), do: now |> DateTime.from_unix!(:millisecond) |> DateTime.add(-60, :second) |> DateTime.to_iso8601()

  defp request(%{native: native}, plan), do: Map.put(plan, "native", native)

  defp request(definition, %{"id" => id}) do
    %{
      "client_request_id" => id,
      "owner" => "trigger:#{definition.name}",
      "title" => "Agent trigger: #{definition.name}",
      "text" => definition.prompt,
      "skills" => [definition.skill],
      "complexity" => definition.complexity
    }
  end

  defp path(root, status, id), do: Path.join([root, status, id <> ".json"])
end
