defmodule Aiur.Commands.ArtifactRootsTest do
  use Aiur.TestSupport

  alias Aiur.Config.Schema
  alias Aiur.{DecisionProjection, DecisionValidation, Workflow}
  alias AiurWeb.CommandMediaResponse

  @ticket %{identifier: "8399", title: "Local Command media", url: "https://github.com/aiur-team/aiur/issues/8399"}

  test "validates extra artifact roots when loading workflow configuration" do
    assert {:ok, config} = Schema.parse(%{})
    assert config.decisions.artifact_roots == []

    for invalid <- ["assets-local", ["assets-local"], [""], [nil], ["/assets/\0local"], ["/"]] do
      assert {:error, {:invalid_workflow_config, message}} = Schema.parse(%{"decisions" => %{"artifact_roots" => invalid}})
      assert message =~ "decisions.artifact_roots"
    end
  end

  test "accepts and serves configured-root media while rejecting paths outside all roots" do
    workflow = Workflow.workflow_file_path()
    base = Path.dirname(workflow)
    assets = Path.join(base, "assets-local")
    workspace = Path.join(base, "workspaces")
    outside = Path.join(base, "outside.png")
    image = Path.join(assets, "image.png")
    escape = Path.join(assets, "escape.png")
    alias_path = Path.join(assets, "alias.png")

    File.mkdir_p!(assets)
    File.write!(image, "image bytes")
    File.write!(outside, "outside bytes")
    File.ln_s!(image, alias_path)
    File.ln_s!(outside, escape)

    write_workflow_file_atomic!(workflow, """
    tracker: {kind: memory}
    workspace: {root: #{Jason.encode!(workspace)}}
    decisions: {artifact_roots: #{Jason.encode!([assets])}}
    """)

    assert :ok = Aiur.WorkflowStore.force_reload()

    assert {:ok, %{media: [item]} = decision} = normalize_media(alias_path)
    assert item.locator == %{kind: :path, value: image}

    persisted = decision |> DecisionProjection.to_json_safe() |> Jason.encode!() |> Jason.decode!()
    assert {:ok, %{media: [^item]}} = DecisionProjection.decode_request_record(persisted, nil)

    conn = CommandMediaResponse.respond(Plug.Test.conn(:get, "/"), {:ok, item})
    assert {200, _headers, "image bytes"} = Plug.Test.sent_resp(conn)

    for path <- [outside, escape] do
      assert {:error, {:decision_invalid, {:media, :artifact_path_outside_root}}} = normalize_media(path)
    end

    File.rm!(image)
    File.ln_s!(outside, image)
    conn = CommandMediaResponse.respond(Plug.Test.conn(:get, "/"), {:ok, item})
    assert {404, _headers, _body} = Plug.Test.sent_resp(conn)
  end

  defp normalize_media(path) do
    media = %{"kind" => "image", "mime_type" => "image/png", "locator" => path, "alt_text" => "Preview"}
    DecisionValidation.normalize(%{"question" => "Use this image?", "blocking" => false, "media" => [media]}, ticket: @ticket)
  end
end
