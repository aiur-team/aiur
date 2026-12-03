defmodule VoiceConverse.MixProject do
  use Mix.Project

  def project do
    [
      app: :voice_converse,
      name: :voice_converse,
      description: "Host-agnostic voice assistant conversation core",
      licenses: ["MIT"],
      version: "0.1.0",
      elixir: "~> 1.19",
      compilers: Mix.compilers() ++ [:voice_converse_native],
      start_permanent: Mix.env() == :prod,
      elixirc_paths: elixirc_paths(Mix.env()),
      deps: deps()
    ]
  end

  def application do
    [extra_applications: [:logger, :crypto]]
  end

  defp elixirc_paths(:test), do: ["lib", "test/support"]
  defp elixirc_paths(_env), do: ["lib"]

  defp deps do
    [
      {:mint, "~> 1.7"},
      {:mint_web_socket, "~> 1.0"},
      {:jason, "~> 1.4"},
      {:yaml_elixir, "~> 2.12"},
      {:telemetry, "~> 1.3"},
      # Optional local transport (MP-E6-C11-T02); compiled only when the host has them.
      {:websock_adapter, "~> 0.6", optional: true},
      {:bandit, "~> 1.12", optional: true}
    ]
  end
end
