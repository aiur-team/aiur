defmodule Aiur.GitHub.HumanReviewNoPr do
  @moduledoc """
  A human-review handoff with no open PR is legitimate only while the ticket has an open blocking Command (#8691).
  """

  @spec verify(map(), boolean()) :: :ok | {:error, {:no_pull_request_for_review, String.t()}}
  def verify(_context, false), do: :ok

  def verify(context, true) do
    open_commands = Keyword.get(context.opts, :open_blocking_commands_fun, &Aiur.Commands.open_blocking_decision_ids/1)

    case open_commands.([context.issue_number]) do
      {:ok, [_ | _]} -> :ok
      _none_or_unavailable -> {:error, {:no_pull_request_for_review, context.issue_number}}
    end
  end
end
