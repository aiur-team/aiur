defmodule Aiur.Ownership.GatewayPlacementTest do
  use ExUnit.Case, async: false

  alias Aiur.Issue
  alias Aiur.Ownership
  alias Aiur.Ownership.{Lease, Record}

  @moduletag :tmp_dir
  @cache :test_ownership_placement_cache
  @repo "owner/game"
  @local %{gateway_id: String.duplicate("a", 26), gateway_label: "PC", daemon_key: "pc"}
  @nook %{gateway_id: String.duplicate("b", 26), gateway_label: "Nook", daemon_key: "nook"}
  @lab %{gateway_id: String.duplicate("c", 26), gateway_label: "Lab", daemon_key: "lab"}

  setup %{tmp_dir: dir} do
    registry = Path.join(dir, "remote-instances.yaml")

    File.write!(registry, """
    version: 1
    instances:
      nook:
        url: http://nook:4710
        gateway_id: #{@nook.gateway_id}
      lab:
        url: http://lab:4710
        gateway_id: #{@lab.gateway_id}
    """)

    isolate(:gateway_registry_path, registry)
    isolate(:machine_settings_path, Path.join(dir, "machine"))
    cache = start_supervised!({Aiur.Gateway.PlacementCache, name: @cache})
    test = self()

    completion = fn
      was_pending?, {:noreply, %{jobs: jobs}}, _ ->
        pending? = map_size(jobs) > 0
        if was_pending? and not pending?, do: send(test, :placement_finished)
        pending?

      pending?, _event, _state ->
        pending?
    end

    :ok = :sys.install(cache, {completion, false})
    :ok
  end

  test "never writes an ownership ref when the only advertised gateway lacks a required asset" do
    assert {:declined, :placement, {:no_eligible_gateway, ["assets:games", "capability:gpu"]}} =
             ensure_owned(
               issue(["requires:capability:gpu"]),
               opts([heartbeat(@nook, ["capability:gpu"], 8)],
                 placement_capabilities: ["capability:gpu"],
                 ownership_place_fun: fn _, _, _, _, _ -> flunk("wrote ownership for an ineligible gateway") end
               )
             )
  end

  test "chooses the eligible gateway with more free slots and records the matching evidence" do
    live = [heartbeat(@nook, ["assets:games"], 3), heartbeat(@lab, ["assets:games"], 2)]

    assert {:declined, :not_owner, %Record{gateway_label: "Nook", reason: "transfer", note: note}} = ensure_owned(issue(), opts(live))
    assert note == "Automatic placement: 2 eligible; priority 1; 3 free slot(s); matches assets:games"

    assert_received {:delegation, %{repo: @repo, ticket: "12", gateway_id: id, epoch: 1}}
    assert id == @nook.gateway_id
  end

  test "respects project priority among available peers and skips full or unrelated builds" do
    live = [
      heartbeat(@nook, ["assets:games"], 2, 0),
      heartbeat(@lab, ["assets:games"], 9, 1)
    ]

    assert {:declined, :not_owner, %Record{gateway_label: "Nook"}} = ensure_owned(issue(), opts(live))

    live = [
      heartbeat(@nook, ["assets:games"], 0, 0),
      heartbeat(@lab, ["assets:games"], 9, 1, "owner/other")
    ]

    assert {:declined, :placement, {:no_eligible_gateway, ["assets:games"]}} = ensure_owned(issue(), opts(live))
  end

  test "a manual transfer keeps its owner, epoch, and note on a later placement pass" do
    live = [heartbeat(@nook, ["assets:games"], 8)]
    options = opts(live, placement_capabilities: ["assets:games"])

    assert {:declined, :not_owner, %Record{gateway_label: "Nook"} = automatic} = ensure_owned(issue(), options)

    manual = %{
      automatic
      | gateway_id: @local.gateway_id,
        gateway_label: @local.gateway_label,
        daemon_key: @local.daemon_key,
        actor: %{kind: "human", id: "cli:operator"},
        epoch: 2,
        previous_epoch: 1,
        note: "Run here for the review"
    }

    options =
      Keyword.merge(options,
        ownership_read_fun: fn @repo, "12", [] -> {:ok, %{record: manual}} end,
        ownership_place_fun: fn _, _, _, _, _ -> flunk("overwrote an existing manual assignment") end
      )

    assert {:ok, ^manual} = ensure_owned(issue(), options)

    assert {:declined, :placement, {:requirements_not_met, ["assets:games"]}} =
             ensure_owned(issue(), Keyword.put(options, :placement_capabilities, []))
  end

  test "never reclaims another machine's expired lease for a ticket this machine cannot run" do
    expired_at = DateTime.add(DateTime.utc_now(), -2 * Lease.ttl_seconds(), :second)
    attrs = Map.merge(@nook, %{repo: @repo, ticket: "12", state: "owned", epoch: 1, previous_epoch: 0, actor: %{kind: "daemon", id: "nook"}, reason: "dispatch", at: DateTime.to_iso8601(expired_at)})
    {:ok, expired} = Record.new(Map.merge(attrs, Lease.grant(expired_at)))

    options =
      opts([],
        ownership_read_fun: fn @repo, "12", [] -> {:ok, %{record: expired}} end,
        ownership_reclaim_fun: fn _, _, _, _, _ -> flunk("reclaimed a ticket this machine cannot run") end
      )

    assert {:declined, :placement, {:requirements_not_met, ["assets:games"]}} = ensure_owned(issue(), options)
  end

  test "requires the asset even in the local-only dispatch path" do
    assert {:declined, :placement, {:requirements_not_met, ["assets:games"]}} =
             ensure_owned(issue(), ownership_enabled: false, placement_capabilities: [])

    assert :disabled = ensure_owned(issue(), ownership_enabled: false, placement_capabilities: ["assets:games"])
  end

  defp ensure_owned(issue, opts) do
    opts = Keyword.put(opts, :placement_cache, @cache)

    case Ownership.ensure_owned(issue, opts) do
      {:declined, :placement, :policy_pending} ->
        assert_receive :placement_finished, 2_000
        Ownership.ensure_owned(issue, opts)

      result ->
        result
    end
  end

  defp issue(labels \\ []),
    do: %Issue{id: "12", identifier: "12", labels: ["requires:assets:games", "agent:todo" | labels], tracker_identity: %Aiur.TrackerIdentity{status: :joinable, owner: "owner", repository: "game"}}

  defp opts(live, overrides \\ []) do
    caller = self()

    Keyword.merge(
      [
        ownership_enabled: true,
        ownership_self: @local,
        ownership_read_fun: fn @repo, "12", [] -> {:ok, %{record: nil}} end,
        ownership_claim_fun: fn _, _, _, _ -> flunk("fell back to a local claim") end,
        ownership_place_fun: fn @repo, "12", %{record: nil}, target, [] ->
          {:ok, record} =
            Record.new(Map.merge(target, %{repo: @repo, ticket: "12", state: "owned", epoch: 1, previous_epoch: 0, at: DateTime.to_iso8601(DateTime.utc_now())}))

          {:won, record}
        end,
        ownership_delegation_fun: fn entry -> send(caller, {:delegation, entry}) end,
        ownership_label_fun: fn _, _ -> :ok end,
        waiting_pass: false,
        placement_capabilities: [],
        placement_slots: 1,
        placement_live_instances: live
      ],
      overrides
    )
  end

  defp heartbeat(gateway, capabilities, slots, priority \\ 1, repo \\ @repo) do
    %{
      instance_id: gateway.daemon_key,
      metadata: %{
        "version" => 1,
        "data" => %{
          "gateway_id" => gateway.gateway_id,
          "gateway_label" => gateway.gateway_label,
          "dispatching" => true,
          "placement" => %{"daemon_key" => gateway.daemon_key, "capabilities" => capabilities, "projects" => %{repo => %{"slots" => slots, "priority" => priority}}}
        }
      }
    }
  end

  defp isolate(key, value) do
    previous = Application.fetch_env(:aiur, key)
    Application.put_env(:aiur, key, value)

    on_exit(fn ->
      case previous do
        {:ok, old} -> Application.put_env(:aiur, key, old)
        :error -> Application.delete_env(:aiur, key)
      end
    end)
  end
end
