defmodule Aiur.Config.StateRoot do
  @moduledoc "Root for durable daemon state; `AIUR_STATE_DIR` replaces `~/.aiur`."

  @spec state_root(map()) :: Path.t()
  def state_root(env \\ System.get_env()) when is_map(env) do
    case env["AIUR_STATE_DIR"] do
      path when is_binary(path) and path != "" -> Path.expand(path)
      _ -> Path.join(env["HOME"] || System.user_home!(), ".aiur")
    end
  end
end
