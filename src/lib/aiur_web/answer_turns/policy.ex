defmodule AiurWeb.AnswerTurns.Policy do
  @moduledoc "Runs the TypeScript answer-turn policy (`priv/answer_turns/policy.mts`) for one decision."

  @spec run(String.t(), map()) :: {:ok, map()} | {:error, :policy_unavailable}
  def run(operation, input) do
    script = Application.app_dir(:aiur, "priv/answer_turns/policy.mts")

    with node when is_binary(node) <- System.find_executable("node"),
         {output, 0} <- System.cmd(node, [script, operation, Jason.encode!(input)], stderr_to_stdout: true),
         {:ok, %{} = decision} <- Jason.decode(output) do
      {:ok, decision}
    else
      _failure -> {:error, :policy_unavailable}
    end
  rescue
    _error in [ArgumentError, ErlangError] -> {:error, :policy_unavailable}
  end
end
