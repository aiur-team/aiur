defmodule Aiur.AgentRunner.Session do
  @moduledoc """
  Runs work in a backend session owned by the calling process.

  The caller supplies session startup (including resume, when applicable),
  the work, and cleanup. Cleanup runs once after successful startup, including
  when the work returns an error or raises.
  """

  @spec run((-> {:ok, session} | {:error, term()}), (session -> result), (session -> term())) ::
          result | {:error, term()}
        when session: term(), result: term()
  def run(start, work, stop) do
    with {:ok, session} <- start.() do
      try do
        work.(session)
      after
        stop.(session)
      end
    end
  end
end
