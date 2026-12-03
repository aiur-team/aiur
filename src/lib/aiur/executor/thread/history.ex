defmodule Aiur.Executor.Thread.History do
  @moduledoc false

  alias Aiur.Commands.Media
  alias Aiur.Conversation.{History, Ref}
  alias Aiur.Executor.ThreadMedia

  @kinds ["message", "operator_message"]

  @spec messages(non_neg_integer(), pos_integer(), term(), keyword()) ::
          {:ok, %{messages: [map()], next_after: non_neg_integer(), queued: [map()]}} | {:error, atom()}
  def messages(after_pos, limit, principal, opts) do
    with {:ok, page} <- journal_page(after_pos, limit, principal),
         {:ok, queued} <- Keyword.get(opts, :queued_fun, fn -> {:ok, []} end).() do
      {:ok, %{messages: Enum.flat_map(page.entries, &message(&1, opts)), next_after: next_after(page, after_pos), queued: Enum.map(queued, &queued(&1, opts))}}
    end
  end

  @spec project_entry(map()) :: map() | nil
  def project_entry(entry) do
    case message(entry, []) do
      [projected] -> projected
      [] -> nil
    end
  end

  defp journal_page(after_pos, limit, principal) do
    case History.list_entries(Ref.executor(), after: after_pos, limit: limit, kinds: @kinds, principal: principal) do
      {:error, :not_found} -> {:ok, %{entries: []}}
      result -> result
    end
  end

  defp queued(item, opts) do
    {text, attachments} = rendered_content(item.body.text, opts)
    %{sent(item.id, text, "queued") | created_at: timestamp(item.inserted_at), attachments: attachments}
  end

  defp message(%{kind: kind, role: role, pos: pos} = entry, opts) when kind in @kinds do
    case thread_role(kind, role) do
      nil ->
        []

      thread_role ->
        {text, attachments} = rendered_content(Map.get(entry, :body) || "", opts)

        [
          %{
            id: "pos_#{pos}",
            pos: pos,
            request_id: delivery_id(entry),
            role: thread_role,
            text: text,
            attachments: attachments,
            created_at: timestamp(Map.get(entry, :occurred_at) || Map.get(entry, :observed_at)),
            delivery: if(thread_role == "operator", do: "delivered")
          }
        ]
    end
  end

  defp message(_entry, _opts), do: []

  defp rendered_content(body, opts) do
    {text, ids} = ThreadMedia.strip_markers(body)
    items = Map.new(ThreadMedia.find_many(ids, Keyword.get(opts, :media_opts, [])))

    attachments =
      Enum.flat_map(ids, fn id ->
        case Map.fetch(items, id) do
          {:ok, item} -> Media.public([item])
          :error -> []
        end
      end)

    {text, attachments}
  end

  defp sent(request_id, text, delivery) do
    %{
      id: "req_#{request_id}",
      pos: nil,
      request_id: request_id,
      role: "operator",
      text: text,
      attachments: [],
      created_at: DateTime.utc_now() |> DateTime.to_iso8601(),
      delivery: delivery
    }
  end

  defp thread_role("message", "agent"), do: "executor"
  defp thread_role("operator_message", role) when role in ["executor_operator", "operator"], do: "operator"
  defp thread_role(_kind, _role), do: nil

  defp delivery_id(entry) do
    refs = Map.get(entry, :refs, %{})

    case Map.get(refs, :delivery_id) || Map.get(refs, "delivery_id") do
      id when is_integer(id) -> id
      id when is_binary(id) -> parse_int(id)
      _ -> nil
    end
  end

  defp parse_int(text) do
    case Integer.parse(text) do
      {id, ""} -> id
      _ -> nil
    end
  end

  defp timestamp(%DateTime{} = at), do: DateTime.to_iso8601(at)
  defp timestamp(at) when is_binary(at), do: at
  defp timestamp(_at), do: nil

  defp next_after(%{entries: []}, after_pos), do: after_pos
  defp next_after(%{entries: entries}, after_pos), do: max(after_pos, entries |> Enum.map(& &1.pos) |> Enum.max())
end
