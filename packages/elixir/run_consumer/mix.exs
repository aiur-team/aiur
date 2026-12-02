defmodule RunConsumer.MixProject do
  use Mix.Project

  def project do
    [
      app: :run_consumer,
      version: "0.1.0",
      elixir: "~> 1.19",
      deps: [
        {:aiur_agent_runner, path: "../agent_runner"},
        {:aiur_orchestration, path: "../orchestration"}
      ]
    ]
  end
end
