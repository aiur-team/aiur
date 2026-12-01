defmodule Aiur.LandingWatch.GreenPolicy do
  @moduledoc false

  alias Aiur.LandingWatch.{Classifier, Journal}

  @spec enabled?(keyword()) :: boolean()
  def enabled?(opts) do
    Keyword.get(opts, :merge_on_green_fun, &Aiur.MergePolicy.merge_on_green?/0).()
  rescue
    _ -> false
  catch
    :exit, _ -> false
  end

  @spec ready?(map(), String.t(), boolean()) :: boolean()
  def ready?(raw, _head, true), do: Classifier.approved_at_head?(raw)
  def ready?(%{"state" => "OPEN", "isDraft" => false, "headRefOid" => head}, head, false), do: true
  def ready?(_, _, _), do: false

  @spec queue(map(), keyword(), (map(), keyword() -> term())) :: term()
  def queue(observation, opts, continue) do
    opts = if enabled?(opts), do: Keyword.put(opts, :merge_on_green?, true), else: opts
    if Journal.merge_group_head_held?(observation.number, observation.head, opts) == {:ok, true}, do: :ok, else: continue.(observation, opts)
  end
end
