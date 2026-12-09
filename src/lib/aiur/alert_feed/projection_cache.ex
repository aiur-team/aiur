defmodule Aiur.AlertFeed.ProjectionCache do
  @moduledoc """
  Per-process cache of the projected alert feed.

  The orchestrator reads the feed several times a minute and it changes about once a
  minute. Decoding and projecting a full 8 MiB ledger each time held the orchestrator
  past control-call deadlines under CPU pressure (open-games, 2026-11-24), so a caller
  reuses its projection until a ledger file's inode, size or mtime changes.
  """

  @key {__MODULE__, :projection}

  @doc """
  Returns the cached alerts for `paths` and `key`, or runs `project`. `project` returns
  `{reads, alerts}`, where `reads` holds one alert list per path in order.
  """
  @spec fetch([Path.t()], term(), (-> {[[map()]], [map()]})) :: [map()]
  def fetch(paths, key, project) do
    identities = Enum.map(paths, &identity/1)
    key = {paths, identities, key}

    case Process.get(@key) do
      {^key, alerts} ->
        alerts

      _stale ->
        {reads, alerts} = project.()
        if Enum.all?(Enum.zip(reads, identities), &complete_read?/1), do: Process.put(@key, {key, alerts})
        alerts
    end
  end

  # A failed read (EMFILE, EACCES) yields no alerts for a file that has bytes. Caching
  # that against the unchanged stat would hide its attentions until the next write.
  defp complete_read?({[], {_inode, size, _mtime}}) when size > 0, do: false
  defp complete_read?(_read), do: true

  # Raw, so the check never queues behind the node's file server.
  defp identity(path) do
    case :file.read_file_info(String.to_charlist(path), [:raw, {:time, :posix}]) do
      {:ok, info} ->
        %File.Stat{inode: inode, size: size, mtime: mtime} = File.Stat.from_record(info)
        {inode, size, mtime}

      {:error, reason} ->
        {:missing, reason}
    end
  end
end
