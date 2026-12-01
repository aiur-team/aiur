defmodule Aiur.TicketDetailMediaTest do
  use ExUnit.Case, async: true

  alias Aiur.TicketDetailMedia

  @secret String.duplicate("m", 64)

  test "a valid signed merge URL resolves to the immutable GitHub raw asset" do
    raw_url = "https://raw.githubusercontent.com/owner/repo/0123456789012345678901234567890123456789/assets/review.png"
    claims = %{"kind" => "merge_url", "url" => raw_url, "mime" => "image/png"}

    assert {:ok, %{locator: %{kind: :url, value: ^raw_url}, mime_type: "image/png"}} = resolve(claims)
  end

  test "signed merge URLs reject an untrusted host" do
    claims = %{"kind" => "merge_url", "url" => "https://attacker.example/asset.png", "mime" => "image/png"}
    assert {:error, :forbidden} = resolve(claims)
  end

  test "a signed merge path outside the repository is forbidden" do
    claims = %{
      "kind" => "merge_path",
      "path" => "/etc/passwd",
      "sha" => "0123456789012345678901234567890123456789",
      "mime" => "image/png"
    }

    assert {:error, :forbidden} = resolve(claims)
  end

  defp resolve(claims) do
    identifier = "644"
    media_id = Jason.encode!(claims) |> Base.url_encode64(padding: false)
    exp = DateTime.to_unix(DateTime.add(DateTime.utc_now(), 300, :second))
    signing_key = @secret <> ":aiur-ticket-detail:ticket-media"
    signature = :crypto.mac(:hmac, :sha256, signing_key, "#{identifier}\n#{media_id}\n#{exp}") |> Base.url_encode64(padding: false)

    TicketDetailMedia.resolve(identifier, media_id, Integer.to_string(exp), signature, secret: @secret)
  end
end
