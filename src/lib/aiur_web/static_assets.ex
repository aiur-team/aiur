defmodule AiurWeb.StaticAssets do
  @moduledoc false

  alias Aiur.CodingAgent

  # Ordered partials (priv/static/css/README.md), relative so a copied warm build globs its own.
  @dashboard_css_glob Path.relative_to(Path.expand("../../priv/static/css/*.css", __DIR__), File.cwd!(), force: true)
  @dashboard_css_parts @dashboard_css_glob |> Path.wildcard() |> Enum.sort()
  @dashboard_fonts_path Path.expand("../../priv/static/aiur-style/fonts.css", __DIR__)
  @dashboard_palette_path Path.expand("../../priv/static/dashboard-palette.css", __DIR__)
  @dom_svg_layout_adapter_path Path.expand("../../priv/static/aiur-dom-svg-layout-adapter.js", __DIR__)
  @phoenix_html_js_path Application.app_dir(:phoenix_html, "priv/static/phoenix_html.js")
  @phoenix_js_path Application.app_dir(:phoenix, "priv/static/phoenix.js")
  @phoenix_live_view_js_path Application.app_dir(:phoenix_live_view, "priv/static/phoenix_live_view.js")
  @layout_vendor_path "priv/static/vendor/elk/0.11.1"

  @revalidated_static_paths ~w(
    aiur-build-order
    aiur-ticket-detail
    aiur-style
    aiur-dom-svg-layout
    aiur-dom-svg-layout-adapter.js
    aiur-dom-svg-layout-loader.js
    build-home
    conversation-scroll-hook.js
    conversation-drawer-hook.js
    conversation-voice-controller.js
    dashboard.css
    nav-toggle-hook.js
    decision-questions-validation.js
    elevenlabs-symbol.svg
    executor-voice-controller.js
    executor-voice-hook.js
    sortable-table-hook.js
    projects-home-hook.js
    gateway-state.js
    gateway-view-hook.js
    streamdeck-emulator-hook.js
    streamdeck-emulator-knob.js
    ticket-context-dialog-hook.js
    time-brush-hook.js
    voice-capture.js
    voice-capture-worklet.js
    voice-input-hook.js
    voice-mode-choice.js
    voice-playback.js
    voice-transport.js
    voice-waveform.js
  )
  @long_lived_static_paths ~w(aiur-logo.png)
  # Served immutably at /aiur-style/fonts; the rest of /aiur-style revalidates.
  @aiur_style_font_files ~w(Bungee-Regular.woff2 JetBrainsMono-Variable.woff2 SpaceGrotesk-Variable.woff2)

  @layout_asset_definitions %{
    engine: %{name: "engine", revision: "elk-0.11.1", file: "elk-worker.min.js"},
    worker: %{name: "worker", revision: "worker-v1", file: "aiur-layout-worker.js"},
    client: %{name: "client", revision: "client-v1", file: "aiur-layout-client.js"}
  }

  @dom_svg_layout_modules %{
    "/aiur-dom-svg-layout-loader.js" => "priv/static/aiur-dom-svg-layout-loader.js",
    "/aiur-dom-svg-layout/lifecycle.js" => "priv/static/aiur-dom-svg-layout/lifecycle.js",
    "/aiur-dom-svg-layout/measurement.js" => "priv/static/aiur-dom-svg-layout/measurement.js",
    "/aiur-dom-svg-layout/protocol.js" => "priv/static/aiur-dom-svg-layout/protocol.js",
    "/aiur-dom-svg-layout/renderer.js" => "priv/static/aiur-dom-svg-layout/renderer.js",
    "/aiur-dom-svg-layout/interaction.js" => "priv/static/aiur-dom-svg-layout/interaction.js",
    "/aiur-dom-svg-layout/interaction-policy.js" => "priv/static/aiur-dom-svg-layout/interaction-policy.js"
  }

  @runtime_static_assets %{
    "/decision-questions-validation.js" => {"application/javascript", "priv/static/decision-questions-validation.js"},
    "/nav-toggle-hook.js" => {"application/javascript", "priv/static/nav-toggle-hook.js"},
    "/ticket-context-dialog-hook.js" => {"application/javascript", "priv/static/ticket-context-dialog-hook.js"},
    "/time-brush-hook.js" => {"application/javascript", "priv/static/time-brush-hook.js"},
    "/projects-home-hook.js" => {"application/javascript", "priv/static/projects-home-hook.js"},
    "/gateway-state.js" => {"application/javascript", "priv/static/gateway-state.js"},
    "/gateway-view-hook.js" => {"application/javascript", "priv/static/gateway-view-hook.js"},
    "/sortable-table-hook.js" => {"application/javascript", "priv/static/sortable-table-hook.js"},
    "/streamdeck-emulator-hook.js" => {"application/javascript", "priv/static/streamdeck-emulator-hook.js"},
    "/streamdeck-emulator-knob.js" => {"application/javascript", "priv/static/streamdeck-emulator-knob.js"},
    "/elevenlabs-symbol.svg" => {"image/svg+xml", "priv/static/elevenlabs-symbol.svg"},
    "/images/github-mark.svg" => {"image/svg+xml", "priv/static/images/github-mark.svg"}
  }

  for part <- @dashboard_css_parts, do: @external_resource(part)
  @external_resource Path.relative_to(@dashboard_fonts_path, File.cwd!(), force: true)
  @external_resource Path.relative_to(@dashboard_palette_path, File.cwd!(), force: true)
  @external_resource Path.relative_to(@dom_svg_layout_adapter_path, File.cwd!(), force: true)
  @external_resource @phoenix_html_js_path
  @external_resource @phoenix_js_path
  @external_resource @phoenix_live_view_js_path

  # aiur-style's faces, embedded once; their relative URLs must resolve from /dashboard.css.
  @dashboard_fonts @dashboard_fonts_path |> File.read!() |> String.replace("url('./fonts/", "url('/aiur-style/fonts/")
  @dashboard_css Enum.join([@dashboard_fonts, Enum.map_join(@dashboard_css_parts, &File.read!/1), File.read!(@dashboard_palette_path)], "\n")
  @dom_svg_layout_adapter File.read!(@dom_svg_layout_adapter_path)
  @phoenix_html_js File.read!(@phoenix_html_js_path)
  @phoenix_js File.read!(@phoenix_js_path)
  @phoenix_live_view_js File.read!(@phoenix_live_view_js_path)

  @assets %{
    "/dashboard.css" => {"text/css", @dashboard_css},
    "/aiur-dom-svg-layout-adapter.js" => {"application/javascript", @dom_svg_layout_adapter},
    "/vendor/phoenix_html/phoenix_html.js" => {"application/javascript", @phoenix_html_js},
    "/vendor/phoenix/phoenix.js" => {"application/javascript", @phoenix_js},
    "/vendor/phoenix_live_view/phoenix_live_view.js" => {"application/javascript", @phoenix_live_view_js}
  }

  # A partial added after compilation is not in the resource list above.
  @doc false
  @spec __mix_recompile__?() :: boolean()
  def __mix_recompile__?, do: @dashboard_css_glob |> Path.wildcard() |> Enum.sort() != @dashboard_css_parts

  @spec revalidated_static_paths() :: [String.t()]
  def revalidated_static_paths, do: @revalidated_static_paths

  @spec long_lived_static_paths() :: [String.t()]
  def long_lived_static_paths, do: @long_lived_static_paths

  @spec aiur_style_font_files() :: [String.t()]
  def aiur_style_font_files, do: @aiur_style_font_files

  @spec provider_asset_paths() :: [String.t()]
  def provider_asset_paths do
    CodingAgent.provider_descriptors()
    |> Enum.flat_map(&[&1.logo, &1.token_icon])
    |> Enum.map(&String.replace_prefix(&1, "/provider-assets/", ""))
    |> Enum.uniq()
    |> Enum.sort()
  end

  @spec served_path?([String.t()]) :: boolean()
  def served_path?(["provider-assets", asset]), do: asset in provider_asset_paths()

  def served_path?([asset | _segments]) do
    asset in @revalidated_static_paths or asset in @long_lived_static_paths
  end

  def served_path?(_path), do: false

  @spec layout_asset_urls() :: %{engine: String.t(), worker: String.t(), client: String.t()}
  def layout_asset_urls do
    case layout_assets() do
      {:ok, assets} ->
        Map.new(@layout_asset_definitions, fn {key, %{name: name}} ->
          {key, get_in(assets, [name, "url"])}
        end)

      :error ->
        %{engine: "", worker: "", client: ""}
    end
  end

  @spec fetch(String.t()) :: {:ok, String.t(), binary()} | :error
  def fetch("/aiur-logo.png") do
    :aiur
    |> Application.app_dir("priv/static/aiur-style/assets/aiur-logo.png")
    |> File.read()
    |> case do
      {:ok, body} -> {:ok, "image/png", body}
      {:error, _reason} -> :error
    end
  end

  def fetch(path) when is_binary(path) do
    case Map.fetch(@runtime_static_assets, path) do
      {:ok, {content_type, asset_path}} -> read_static_asset(content_type, asset_path)
      :error -> fetch_provider_asset(path)
    end
  end

  defp fetch_provider_asset(path) do
    if provider_asset?(path) do
      path
      |> String.replace_prefix("/provider-assets/", "")
      |> then(&read_static_asset("image/svg+xml", Path.join("priv/static", &1)))
    else
      fetch_dom_svg_layout_module(path)
    end
  end

  defp provider_asset?(path) do
    Enum.any?(CodingAgent.provider_descriptors(), fn descriptor -> path in [descriptor.logo, descriptor.token_icon] end)
  end

  defp fetch_dom_svg_layout_module(path) do
    case Map.fetch(@dom_svg_layout_modules, path) do
      {:ok, asset_path} -> read_static_asset("application/javascript", asset_path)
      :error -> fetch_embedded_or_layout_asset(path)
    end
  end

  defp read_static_asset(content_type, asset_path) do
    case File.read(Application.app_dir(:aiur, asset_path)) do
      {:ok, body} -> {:ok, content_type, body}
      {:error, _reason} -> :error
    end
  end

  defp fetch_embedded_or_layout_asset(path) do
    with :error <- Map.fetch(@assets, path),
         {:ok, {content_type, asset_path, expected_size, expected_sha256}} <- layout_asset(path),
         {:ok, body} <- File.read(Application.app_dir(:aiur, asset_path)),
         true <- byte_size(body) == expected_size,
         true <- sha256(body) == expected_sha256 do
      {:ok, content_type, body}
    else
      {:ok, {content_type, body}} -> {:ok, content_type, body}
      _ -> :error
    end
  end

  defp layout_asset(path) do
    with {:ok, assets} <- layout_assets(),
         {_name, asset} <- Enum.find(assets, fn {_name, asset} -> asset["url"] == path end) do
      {:ok,
       {
         asset["contentType"],
         Path.join(@layout_vendor_path, asset["file"]),
         asset["bytes"],
         asset["sha256"]
       }}
    else
      _ -> :error
    end
  end

  defp layout_assets do
    with {:ok, manifest} <- read_layout_manifest(),
         assets when is_map(assets) <- Map.get(manifest, "assets"),
         true <- manifest["schema"] == 1,
         true <- MapSet.equal?(MapSet.new(Map.keys(assets)), MapSet.new(Enum.map(@layout_asset_definitions, fn {_key, %{name: name}} -> name end))),
         {:ok, verified_assets} <- verify_layout_assets(assets),
         true <- get_in(verified_assets, ["worker", "engineUrl"]) == get_in(verified_assets, ["engine", "url"]) do
      {:ok, verified_assets}
    else
      _ -> :error
    end
  end

  defp read_layout_manifest do
    :aiur
    |> Application.app_dir(Path.join(@layout_vendor_path, "manifest.json"))
    |> File.read()
    |> case do
      {:ok, body} -> Jason.decode(body)
      {:error, _reason} -> :error
    end
  end

  defp verify_layout_assets(assets) do
    @layout_asset_definitions
    |> Enum.reduce_while({:ok, %{}}, fn {_key, definition}, {:ok, verified_assets} ->
      asset = Map.get(assets, definition.name)

      if valid_layout_asset?(asset, definition) do
        {:cont, {:ok, Map.put(verified_assets, definition.name, asset)}}
      else
        {:halt, :error}
      end
    end)
  end

  defp valid_layout_asset?(asset, definition) when is_map(asset) do
    Enum.all?([
      expected_asset_keys?(asset, definition),
      matches_asset_file?(asset, definition),
      valid_asset_metadata?(asset),
      content_addressed_asset_url?(asset, definition),
      valid_worker_engine_url?(asset, definition)
    ])
  end

  defp valid_layout_asset?(_asset, _definition), do: false

  defp expected_asset_keys?(asset, %{name: "worker"}) do
    MapSet.equal?(MapSet.new(Map.keys(asset)), MapSet.new(["engineUrl", "file", "sha256", "bytes", "contentType", "url"]))
  end

  defp expected_asset_keys?(asset, _definition) do
    MapSet.equal?(MapSet.new(Map.keys(asset)), MapSet.new(["file", "sha256", "bytes", "contentType", "url"]))
  end

  defp matches_asset_file?(asset, %{file: file}), do: asset["file"] == file

  defp valid_asset_metadata?(asset) do
    asset["contentType"] == "application/javascript" and
      is_integer(asset["bytes"]) and asset["bytes"] > 0 and
      is_binary(asset["sha256"]) and Regex.match?(~r/^[a-f0-9]{64}$/, asset["sha256"])
  end

  defp content_addressed_asset_url?(asset, %{revision: revision, file: file}) do
    asset["url"] == "/vendor/layout/#{revision}/#{asset["sha256"]}/#{file}"
  end

  defp valid_worker_engine_url?(asset, %{name: "worker"}), do: is_binary(asset["engineUrl"])
  defp valid_worker_engine_url?(_asset, _definition), do: true

  defp sha256(body), do: :crypto.hash(:sha256, body) |> Base.encode16(case: :lower)
end
