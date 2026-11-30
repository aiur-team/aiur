defmodule Aiur.WorkflowEngine.Runtime do
  @moduledoc false

  @spec open(map()) :: port() | nil
  def open(settings) do
    executable = System.get_env("AIUR_JS_RUNTIME") || System.find_executable("node")

    with executable when is_binary(executable) and executable != "" <- executable,
         priv when is_list(priv) <- :code.priv_dir(:aiur) do
      script = Path.join(List.to_string(priv), "workflow_engine/stdio.mts")
      Port.open({:spawn_executable, executable}, [:binary, :exit_status, {:line, 65_536}, args: ["--no-warnings", script, Jason.encode!(settings)]])
    else
      _ -> nil
    end
  rescue
    ArgumentError -> nil
    ErlangError -> nil
  end

  @spec send_frame(port(), map()) :: boolean()
  def send_frame(port, frame) do
    case Jason.encode(frame) do
      {:ok, json} -> Port.command(port, [json, "\n"])
      {:error, _} -> false
    end
  rescue
    ArgumentError -> false
  end

  @spec result(map()) :: {:ok, term()} | {:error, term()}
  def result(%{"ok" => value}), do: {:ok, value}
  def result(%{"error" => "invalid_workflow", "detail" => message}), do: {:error, {:invalid_workflow, message}}
  def result(%{"error" => "not_found"}), do: {:error, :not_found}
  def result(%{"error" => "workflow_exists"}), do: {:error, :workflow_exists}
  def result(%{"error" => "terminal_ticket"}), do: {:error, :terminal_ticket}
  def result(_message), do: {:error, :workflow_engine_unavailable}
end
