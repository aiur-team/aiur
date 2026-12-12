defmodule AiurWeb.BuildActivity.Scope do
  @moduledoc false

  alias Aiur.Commands.HostGrants
  alias Aiur.Project.Context
  alias AiurWeb.CommandsScopeAuth

  @repository ~r/\A[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\z/
  @member ~r/\A(?:[1-9][0-9]{0,9}|pack:(?!\.{1,2}\/)[A-Za-z0-9_.-]{1,64}\/(?!\.{1,2}\z)[A-Za-z0-9_.-]{1,64})\z/

  @spec mint(Plug.Conn.t(), map()) :: {:ok, map()} | {:error, :invalid_scope}
  def mint(conn, %{"principal" => principal, "repository" => repository, "members" => members} = params)
      when is_binary(repository) and is_list(members) do
    with {:ok, secret} <- CommandsScopeAuth.activity_secret(conn),
         {:ok, repository} <- repository(repository),
         {:ok, qualified} <- qualify(members, repository),
         {:ok, minted} <- HostGrants.mint(principal, qualified, secret: secret, project: Context.current_id(), expires_in: Map.get(params, "expires_in", 900)) do
      {:ok, %{"token" => minted.token, "expires_at" => DateTime.to_iso8601(minted.scope.expires_at)}}
    else
      _invalid -> {:error, :invalid_scope}
    end
  end

  def mint(_conn, _params), do: {:error, :invalid_scope}

  @spec resolve(map() | nil) :: {:ok, map()} | {:error, :not_found}
  def resolve(%{subject: subject, tickets: [first | _] = tickets} = scope) do
    [repo | _] = String.split(first, "#", parts: 2)

    with true <- Map.get(scope, :project) == Context.current_id(),
         {:ok, repository} <- repository(repo),
         members <- Enum.map(tickets, &member(&1, repository)),
         true <- Enum.all?(members, &is_binary/1) do
      binding = {subject, repository, Context.current_id(), Enum.sort(members)}
      digest = :crypto.hash(:sha256, :erlang.term_to_binary(binding)) |> Base.url_encode64(padding: false)
      {:ok, %{repository: repository, members: MapSet.new(members), binding: digest}}
    else
      _invalid -> {:error, :not_found}
    end
  end

  def resolve(_scope), do: {:error, :not_found}

  @spec matches?(term(), String.t()) :: boolean()
  def matches?(%{url: url}, repository) when is_binary(url) do
    with %URI{scheme: "https", host: "github.com", path: "/" <> path, query: nil, fragment: nil, userinfo: nil} <- URI.parse(url),
         {:ok, normalized} <- repository(String.trim_trailing(path, "/")) do
      normalized == repository
    else
      _unknown -> false
    end
  end

  def matches?(_source, _repository), do: false

  @spec includes?(map(), String.t()) :: boolean()
  def includes?(scope, id), do: MapSet.member?(scope.members, member_key(id))

  defp repository(value) do
    if byte_size(value) <= 120 and Regex.match?(@repository, value), do: {:ok, String.downcase(value)}, else: :error
  end

  defp qualify(members, repository) do
    if length(members) in 1..500 and Enum.all?(members, &valid_member?/1),
      do: {:ok, Enum.map(members, &(repository <> "#" <> member_key(&1)))},
      else: :error
  end

  defp member(qualified, repository) do
    case String.split(qualified, "#", parts: 2) do
      [^repository, id] -> if Regex.match?(~r/\A(?:[1-9][0-9]{0,9}|plan-[0-9a-f]{64})\z/, id), do: id
      _unscoped -> nil
    end
  end

  defp valid_member?(id), do: is_binary(id) and Regex.match?(@member, id)

  # Commands normalizes its locators to lowercase. Bind the exact case of the
  # planning identifier without widening the grant to a similarly named item.
  defp member_key("pack:" <> _rest = id),
    do: "plan-" <> Base.encode16(:crypto.hash(:sha256, id), case: :lower)

  defp member_key(id), do: id
end
