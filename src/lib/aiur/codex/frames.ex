defmodule Aiur.Codex.Frames do
  @moduledoc """
  Codex-specific request frame builders.
  """

  alias Aiur.AgentTools.Catalog

  @thread_start_id 2
  @turn_start_id 3
  @rate_limits_read_id 4
  @account_read_id 5
  @liveness_rate_limits_read_id 6

  @spec thread_start_id() :: 2
  def thread_start_id, do: @thread_start_id

  @spec turn_start_id() :: 3
  def turn_start_id, do: @turn_start_id

  @spec rate_limits_read_id() :: 4
  def rate_limits_read_id, do: @rate_limits_read_id

  @spec account_read_id() :: 5
  def account_read_id, do: @account_read_id

  @doc false
  @spec liveness_rate_limits_read_id() :: 6
  def liveness_rate_limits_read_id, do: @liveness_rate_limits_read_id

  @doc false
  @spec liveness_rate_limits_read_frame() :: map()
  def liveness_rate_limits_read_frame do
    %{"method" => "account/rateLimits/read", "id" => liveness_rate_limits_read_id(), "params" => nil}
  end

  @spec rate_limits_read_frame() :: map()
  def rate_limits_read_frame do
    %{
      "method" => "account/rateLimits/read",
      "id" => rate_limits_read_id(),
      "params" => nil
    }
  end

  @spec account_read_frame() :: map()
  def account_read_frame do
    %{
      "method" => "account/read",
      "id" => account_read_id(),
      "params" => %{}
    }
  end

  @spec thread_init_frame(String.t() | nil, Path.t(), map()) :: map()
  def thread_init_frame(nil, workspace, %{approval_policy: approval_policy, thread_sandbox: thread_sandbox} = policies) do
    %{
      "method" => "thread/start",
      "id" => thread_start_id(),
      "params" =>
        put_service_tier(
          %{
            "approvalPolicy" => approval_policy,
            "sandbox" => thread_sandbox,
            "cwd" => workspace,
            "dynamicTools" => Catalog.specs()
          },
          policies
        )
    }
  end

  def thread_init_frame(resume_thread_id, workspace, %{approval_policy: approval_policy, thread_sandbox: thread_sandbox} = settings)
      when is_binary(resume_thread_id) do
    %{
      "method" => "thread/resume",
      "id" => thread_start_id(),
      "params" =>
        %{
          "threadId" => resume_thread_id,
          "approvalPolicy" => approval_policy,
          "sandbox" => thread_sandbox,
          "cwd" => workspace
        }
        |> Map.merge(resume_overrides(settings))
        |> put_service_tier(settings)
    }
  end

  defp resume_overrides(settings) do
    # thread/resume accepts reasoning effort through config. The direct effort field is on turn/start.
    config = if effort = Map.get(settings, :effort), do: %{"model_reasoning_effort" => effort}
    Map.reject(%{"model" => Map.get(settings, :model), "config" => config}, fn {_key, value} -> is_nil(value) end)
  end

  # A resumed thread ignores the launch-time `service_tier` config, so the tier
  # rides on both requests. Without one, Codex keeps the thread's own tier.
  defp put_service_tier(params, %{service_tier: tier}) when is_binary(tier), do: Map.put(params, "serviceTier", tier)
  defp put_service_tier(params, _settings), do: params

  @spec turn_start_frame(String.t(), String.t(), map(), Path.t(), String.t() | map(), map(), map()) :: map()
  def turn_start_frame(thread_id, prompt, issue, workspace, approval_policy, turn_sandbox_policy, overrides \\ %{}) do
    %{
      "method" => "turn/start",
      "id" => turn_start_id(),
      "params" =>
        Map.merge(
          %{
            "threadId" => thread_id,
            "input" => [
              %{
                "type" => "text",
                "text" => prompt
              }
            ],
            "cwd" => workspace,
            "title" => "#{issue.identifier}: #{issue.title}",
            "approvalPolicy" => approval_policy,
            "sandboxPolicy" => turn_sandbox_policy
          },
          overrides
        )
    }
  end

  @spec turn_steer_frame(map(), integer(), String.t(), String.t()) :: map()
  def turn_steer_frame(session, request_id, text, expected_turn_id) do
    %{
      "method" => "turn/steer",
      "id" => request_id,
      "params" => %{
        "threadId" => session.thread_id,
        "input" => [%{"type" => "text", "text" => text}],
        "expectedTurnId" => expected_turn_id
      }
    }
  end

  @spec operator_turn_frame(map(), integer(), String.t()) :: map()
  def operator_turn_frame(session, request_id, text) do
    %{
      "method" => "turn/start",
      "id" => request_id,
      "params" => %{
        "threadId" => session.thread_id,
        "input" => [%{"type" => "text", "text" => text}],
        "cwd" => session.workspace,
        "approvalPolicy" => Map.get(session, :approval_policy),
        "sandboxPolicy" => Map.get(session, :turn_sandbox_policy)
      }
    }
  end
end
