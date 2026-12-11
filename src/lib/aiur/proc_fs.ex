defmodule Aiur.ProcFs do
  @moduledoc false
  # Host-wide /proc scans read hundreds of entries per pass. The File module routes every call
  # through the single :file_server_2 process, which the orchestrator also waits on, so a scan
  # under host load queued the orchestrator's own file calls behind it (#8959). These raw calls
  # keep the File return shapes and skip the file server.

  @spec ls(Path.t()) :: {:ok, [String.t()]} | {:error, term()}
  def ls(path) do
    with {:ok, entries} <- :prim_file.list_dir(path), do: {:ok, Enum.map(entries, &IO.chardata_to_string/1)}
  end

  @spec read_link(Path.t()) :: {:ok, String.t()} | {:error, term()}
  def read_link(path) do
    with {:ok, target} <- :prim_file.read_link(path), do: {:ok, IO.chardata_to_string(target)}
  end

  @spec stat(Path.t()) :: {:ok, File.Stat.t()} | {:error, term()}
  def stat(path) do
    with {:ok, info} <- :prim_file.read_file_info(path), do: {:ok, File.Stat.from_record(info)}
  end
end
