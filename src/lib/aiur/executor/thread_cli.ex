defmodule Aiur.Executor.ThreadCLI do
  @moduledoc false

  alias Aiur.ControlCLI.Protocol, as: Protocol
  alias Aiur.Executor.Thread

  @spec say(String.t(), [Path.t()]) :: :ok
  def say(text, attachments) when is_binary(text) and is_list(attachments) do
    case Thread.say(text, attachments) do
      {:ok, message} ->
        IO.puts(Jason.encode!(message))
        Protocol.exit_marker(0)

      {:error, reason} ->
        IO.puts(:stderr, "aiur: executor say failed (#{reason})")
        Protocol.exit_marker(if(reason in [:invalid_text, :invalid_upload, :unsupported_attachment_type, :attachment_too_large, :too_many_attachments], do: 64, else: 1))
    end
  end

  def say(_text, _attachments) do
    IO.puts(:stderr, "aiur: executor say requires text and optional attachment paths")
    Protocol.exit_marker(64)
  end
end
