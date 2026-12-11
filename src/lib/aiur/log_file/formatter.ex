defmodule Aiur.LogFile.Formatter do
  @moduledoc false
  # Logger formats in the calling process. With `single_line: true`, :logger_formatter runs a
  # regex over every message, which was 8 % of the orchestrator's samples under load (#8959).
  # A binary message with no newline and no edge whitespace is already single-line, so it skips
  # that pass; every other message keeps the stock single-line formatting. Output is identical.

  @single_line_template [:time, " ", :level, ": ", :msg, "\n"]

  @spec format(:logger.log_event(), :logger.formatter_config()) :: :unicode.chardata()
  def format(%{msg: {:string, message}} = event, config) when is_binary(message) do
    if single_line?(message),
      do: :logger_formatter.format(event, config |> Map.put(:single_line, false) |> Map.put_new(:template, @single_line_template)),
      else: :logger_formatter.format(event, config)
  end

  def format(event, config), do: :logger_formatter.format(event, config)

  @spec check_config(:logger.formatter_config()) :: :ok | {:error, term()}
  def check_config(config), do: :logger_formatter.check_config(config)

  defp single_line?(""), do: true

  defp single_line?(message) do
    :binary.match(message, "\n") == :nomatch and :binary.first(message) not in [?\s, ?\r] and :binary.last(message) not in [?\s, ?\r]
  end
end
