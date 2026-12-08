defmodule Aiur.Usage.Headless.CatalogProductionTest do
  # Swaps the global Mix env while compiling, so it cannot run concurrently.
  use ExUnit.Case, async: false

  @catalog_path Path.expand("../../../../lib/aiur/usage/headless/catalog.ex", __DIR__)

  @module_line "defmodule Aiur.Usage.Headless.Catalog do"

  test "the production catalog lists only adapters shipped in lib/" do
    catalog = compile_as_prod()

    for adapter <- catalog.adapters() do
      source = to_string(adapter.module_info(:compile)[:source])
      # A seeded build cache records another checkout's root, so match below src/ only.
      assert source =~ "/src/lib/", "#{inspect(adapter)} is not compiled from lib/: #{source}"
    end

    assert catalog.adapters_for(:fake) == []
    assert catalog.adapters_for(:openrouter) == [Aiur.Usage.Headless.OpenRouter.RequestUsage]
    assert is_map(catalog.relationship_catalog())
  end

  # Compiles the real catalog source under another name, taking its non-test branches.
  defp compile_as_prod do
    original = File.read!(@catalog_path)
    # A missed rename would redefine the real catalog for the rest of the run.
    assert original =~ @module_line
    source = String.replace(original, @module_line, "defmodule Aiur.Usage.Headless.ProductionCatalogProbe do")

    previous = Mix.env()

    try do
      Mix.env(:prod)
      [{module, _binary}] = Code.compile_string(source, @catalog_path)
      module
    after
      Mix.env(previous)
    end
  end
end
