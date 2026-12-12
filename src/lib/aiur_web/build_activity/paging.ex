defmodule AiurWeb.BuildActivity.Paging do
  @moduledoc false

  @salt "aiur:build-activity:history:v1"
  @max_age 900
  @limit 100
  @default 40

  @spec limit(term()) :: {:ok, pos_integer()} | {:error, :invalid_request}
  def limit(nil), do: {:ok, @default}

  def limit(value) when is_binary(value) do
    case Integer.parse(value) do
      {size, ""} when size in 1..@limit -> {:ok, size}
      _invalid -> {:error, :invalid_request}
    end
  end

  def limit(_value), do: {:error, :invalid_request}

  @spec verify(String.t(), term(), term(), pos_integer()) :: {:ok, map()} | {:error, :invalid_cursor}
  def verify(secret, cursor, binding, limit) when is_binary(cursor) and byte_size(cursor) <= 2_048 do
    case Phoenix.Token.verify(secret, @salt, cursor, max_age: @max_age) do
      {:ok, %{binding: ^binding, version: version, offset: offset, limit: ^limit}}
      when is_binary(version) and is_integer(offset) and offset > 0 ->
        {:ok, %{version: version, offset: offset}}

      _invalid ->
        {:error, :invalid_cursor}
    end
  end

  def verify(_secret, _cursor, _binding, _limit), do: {:error, :invalid_cursor}

  @spec attach(map(), String.t(), term(), pos_integer()) :: map()
  def attach(%{"version" => version} = body, secret, binding, limit) do
    update_in(body["history"], fn history ->
      {offset, history} = Map.pop(history, "next_offset")
      cursor = if offset, do: Phoenix.Token.sign(secret, @salt, %{version: version, offset: offset, binding: binding, limit: limit})
      Map.put(history, "next_cursor", cursor)
    end)
  end
end
