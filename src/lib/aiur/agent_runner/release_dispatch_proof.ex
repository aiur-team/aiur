defmodule Aiur.AgentRunner.ReleaseDispatchProof do
  @moduledoc false

  @doc "Acknowledges a committed dispatch to the launcher supervising this candidate boot."
  @spec record() :: :ok
  def record do
    with path when is_binary(path) and path != "" <- System.get_env("AIUR_RELEASE_KEEPER_PROOF"),
         true <- File.dir?(Path.dirname(path)),
         sha when is_binary(sha) <- Aiur.BuildStamp.running()["source_sha"] do
      File.write(path, sha <> "\n", [:exclusive])
    end

    :ok
  end
end
