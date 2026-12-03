defmodule AiurWeb.GithubWebhook.Secrets do
  @moduledoc false

  import Bitwise

  alias Aiur.Project.Context
  alias AiurWeb.GithubWebhook

  @max_file_bytes 128 * 1024

  @spec for_delivery(Plug.Conn.t()) :: String.t() | nil | :unlisted_repo
  def for_delivery(conn) do
    case Context.without(&Aiur.Config.settings/0) do
      {:ok, %{webhooks: %{secrets_file: path}}} when is_binary(path) and path != "" -> repo_secret(path, conn)
      _default -> System.get_env("AIUR_GITHUB_WEBHOOK_SECRET")
    end
  end

  defp repo_secret(path, conn) do
    path = Path.expand(path)

    with {:ok, body} <- GithubWebhook.payload(conn),
         repo when is_binary(repo) <- GithubWebhook.repository(body),
         {:ok, %{type: :regular, mode: mode, size: size}} when band(mode, 0o777) == 0o600 and size <= @max_file_bytes <- File.stat(path),
         {:ok, document} <- File.read(path),
         {:ok, %{} = secrets} <- Jason.decode(document) do
      Map.get(secrets, repo, :unlisted_repo)
    else
      nil -> :unlisted_repo
      {:error, reason} when reason in [:body_not_parsed, :form_payload_missing, :form_payload_not_an_object, :form_payload_not_json] -> :unlisted_repo
      _missing -> nil
    end
  end
end
