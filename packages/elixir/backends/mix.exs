defmodule AiurBackends.MixProject do
  use Mix.Project

  def project do
    [
      app: :aiur_backends,
      version: "0.1.0",
      elixir: "~> 1.19",
      deps: [{:jason, "~> 1.4"}, {:req, "~> 0.7"}, {:yaml_elixir, "~> 2.12"}]
    ]
  end

  def application, do: [extra_applications: [:logger]]
end
