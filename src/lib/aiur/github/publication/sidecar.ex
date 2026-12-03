defmodule Aiur.GitHub.Publication.Sidecar do
  @moduledoc false

  @max_output_bytes 1_000_000
  @max_wait_ms 600_000

  @errors Map.new(
            ~w(base_commit_unavailable base_commit_changed commit_not_based_on_authorized_base publication_commit_unavailable publication_would_rewind_branch publication_git_failed publication_git_timeout source_unavailable workspace_branch_mismatch workspace_commit_mismatch)a,
            &{Atom.to_string(&1), &1}
          )

  @spec run(map()) :: {:ok, String.t()} | {:error, atom()}
  def run(request) do
    with node when is_binary(node) <- System.find_executable("node"),
         script <- Path.join(:code.priv_dir(:aiur), "github-publication/index.mjs"),
         result <- invoke(node, script, Jason.encode!(request)) do
      case result do
        {:ok, output} -> decode(output)
        {:error, :sidecar_timeout} -> {:error, :publication_git_timeout}
        {:error, _reason} -> {:error, :publication_git_failed}
      end
    else
      nil -> {:error, :node_unavailable}
    end
  rescue
    _error -> {:error, :publication_git_failed}
  end

  defp invoke(node, script, input) do
    port =
      Port.open({:spawn_executable, node}, [
        :binary,
        :exit_status,
        :use_stdio,
        :hide,
        args: [script],
        env: [{~c"NODE_OPTIONS", false}, {~c"GITHUB_TOKEN", false}, {~c"GH_TOKEN", false}]
      ])

    try do
      Port.command(port, [input, "\n"])
      collect(port, System.monotonic_time(:millisecond) + @max_wait_ms, [], 0)
    after
      if Port.info(port), do: Port.close(port)
    end
  rescue
    ArgumentError -> {:error, :sidecar_unavailable}
  end

  defp collect(port, deadline, chunks, size) do
    receive do
      {^port, {:data, data}} when size + byte_size(data) <= @max_output_bytes ->
        collect(port, deadline, [data | chunks], size + byte_size(data))

      {^port, {:exit_status, _status}} ->
        {:ok, chunks |> Enum.reverse() |> IO.iodata_to_binary()}

      {^port, _failure} ->
        {:error, :sidecar_failed}
    after
      max(deadline - System.monotonic_time(:millisecond), 0) -> {:error, :sidecar_timeout}
    end
  end

  defp decode(output) do
    case Jason.decode(output) do
      {:ok, %{"head_sha" => sha}} when is_binary(sha) -> {:ok, sha}
      {:ok, %{"error" => reason}} -> {:error, Map.get(@errors, reason, :publication_git_failed)}
      _invalid -> {:error, :publication_git_failed}
    end
  end
end
