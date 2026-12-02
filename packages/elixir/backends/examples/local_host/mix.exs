defmodule BackendConsumer.MixProject do
  use Mix.Project

  def project do
    [
      app: :backend_consumer,
      version: "0.1.0",
      elixir: "~> 1.19",
      deps: [{:aiur_backends, path: "../.."}]
    ]
  end
end
