defmodule Aiur.PrMerge.Reviews do
  @moduledoc false
  alias Aiur.PrMerge.Client
  @decisive ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]

  @spec read(function(), String.t(), pos_integer(), String.t()) :: {:ok, map()} | {:error, String.t()}
  @spec read(function(), String.t(), pos_integer(), String.t(), boolean()) :: {:ok, map()} | {:error, String.t()}
  def read(api, repo, number, head, include_evidence? \\ false) do
    with {:ok, reviews} <- Client.pages(api, "repos/#{repo}/pulls/#{number}/reviews"),
         true <- Enum.all?(reviews, &valid?/1) do
      decisions =
        reviews
        |> Enum.filter(&(&1["state"] in @decisive))
        |> Enum.sort_by(&{timestamp(&1["submitted_at"]), &1["id"]})
        |> Enum.reduce(%{}, &Map.put(&2, &1["user"]["id"], &1))
        |> Map.values()

      verdict =
        %{
          approved: Enum.any?(decisions, &(&1["state"] == "APPROVED" and &1["commit_id"] == head)),
          changes_requested: Enum.any?(decisions, &(&1["state"] == "CHANGES_REQUESTED"))
        }

      evidence = %{
        standing: Enum.filter(decisions, &(&1["state"] == "APPROVED" and &1["commit_id"] == head)),
        comments: Enum.filter(reviews, &(&1["state"] == "COMMENTED" and &1["commit_id"] == head))
      }

      {:ok, if(include_evidence?, do: Map.merge(verdict, evidence), else: verdict)}
    else
      {:error, _reason} = error -> error
      _ -> {:error, "invalid GitHub review observation"}
    end
  end

  @spec policy_evidence(map(), map()) :: map()
  def policy_evidence(reviews, github) do
    %{
      standing: Enum.map(reviews.standing, &with_body/1),
      comments: Enum.map(reviews.comments, &with_body/1),
      humans: Enum.map(github.human_mergers, &normalize_login/1),
      worker: normalize_login(github.bot_account),
      excluded: [github.bot_account, github.github_app.account] |> Enum.reject(&is_nil/1) |> Enum.map(&normalize_login/1)
    }
  end

  defp with_body(review), do: Map.put(identity(review), "body", first_line(review["body"]))
  defp identity(review), do: review |> Map.take(["state", "commit_id"]) |> Map.put("user", Map.take(review["user"], ["id", "login", "type"]))
  defp first_line(body) when is_binary(body), do: body |> String.slice(0, 512) |> String.split(["\r", "\n"], parts: 2) |> hd()
  defp first_line(_body), do: nil
  defp normalize_login(login) when is_binary(login), do: login |> String.trim() |> String.downcase()
  defp normalize_login(_login), do: nil

  defp valid?(%{"id" => id, "user" => %{"id" => user}, "state" => state} = review) when is_integer(id) and is_integer(user) do
    case state do
      state when state in @decisive -> is_binary(review["commit_id"]) and valid_timestamp?(review["submitted_at"])
      state when state in ["COMMENTED", "PENDING"] -> true
      _ -> false
    end
  end

  defp valid?(_review), do: false

  defp timestamp(value) do
    {:ok, datetime, _offset} = DateTime.from_iso8601(value)
    DateTime.to_unix(datetime, :microsecond)
  end

  defp valid_timestamp?(value) when is_binary(value), do: match?({:ok, _, _}, DateTime.from_iso8601(value))
  defp valid_timestamp?(_value), do: false
end
