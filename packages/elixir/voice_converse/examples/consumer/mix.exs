defmodule VoiceConverseConsumer.MixProject do
  use Mix.Project

  def project do
    [app: :voice_converse_consumer, version: "0.1.0", elixir: "~> 1.19", start_permanent: false, deps: deps()]
  end

  def application, do: [extra_applications: [:logger]]

  defp deps do
    [{:voice_converse, git: "https://github.com/aiur-team/aiur", sparse: "packages/elixir/voice_converse", ref: System.fetch_env!("VOICE_CONVERSE_REF")}]
  end
end
