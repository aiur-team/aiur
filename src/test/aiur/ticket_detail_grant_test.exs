defmodule Aiur.TicketDetailGrantTest do
  use ExUnit.Case, async: true

  alias Aiur.TicketDetailGrant

  @secret String.duplicate("s", 64)

  test "ticket grant authorizes only its explicit ticket set" do
    assert {:ok, %{token: token}} = TicketDetailGrant.mint("host-user", %{"tickets" => ["644", 645]}, secret: @secret)
    assert {:ok, %{subject: "host-user", scope: %{"tickets" => ["644", "645"]}}} = TicketDetailGrant.verify(token, secret: @secret)
    assert {:error, :invalid_grant} = TicketDetailGrant.mint("host-user", %{"tickets" => ["644", "nope"]}, secret: @secret)
  end

  test "repository grant is normalized and expires" do
    now = DateTime.utc_now()
    assert {:ok, %{token: token}} = TicketDetailGrant.mint("host-user", %{"repo" => "Aiur-Team/Aiur"}, secret: @secret, now: now, ttl_s: 1)
    assert {:ok, %{scope: %{"repo" => "aiur-team/aiur"}}} = TicketDetailGrant.verify(token, secret: @secret, now: now)
    assert {:error, :expired} = TicketDetailGrant.verify(token, secret: @secret, now: DateTime.add(now, 2, :second))
  end

  test "tampered signatures and ambiguous scopes are rejected" do
    assert {:ok, %{token: token}} = TicketDetailGrant.mint("host-user", %{"tickets" => ["644"]}, secret: @secret)
    assert {:error, :invalid_grant} = TicketDetailGrant.verify(token <> "x", secret: @secret)
    assert {:error, :invalid_grant} = TicketDetailGrant.mint("host-user", %{"repo" => "a/b", "tickets" => ["644"]}, secret: @secret)
  end
end
