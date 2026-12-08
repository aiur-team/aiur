defmodule Aiur.Orchestrator.TicketTransitionGuardTest do
  use ExUnit.Case, async: false

  @writers [Aiur.Tracker, Aiur.GitHub.Tracker, Aiur.GitHub.Client, Aiur.GitHub.IssueState, Aiur.Memory.Tracker, Aiur.Linear.Tracker]
  @write_functions [:update_issue_state, :add_label, :remove_label, :swap_labels, :do_update_issue_state]
  @allowed [Aiur.Orchestrator.TicketTransition | @writers]
  # Dev-only sandbox reset deliberately uses gh rather than the production owner.
  @allowed_paths ["lib/aiur/test_reset.ex"]

  test "compiled lifecycle writes belong only to the transition owner and adapters" do
    calls = compiled_calls()
    assert Enum.any?(calls, &(&1.callee == {Aiur.Tracker, :fetch_issue_states_by_ids, 1})), "xref must collect real compiled calls"

    violations =
      Enum.filter(calls, fn %{callee: {module, function, _}, caller_module: caller, file: file} ->
        module in @writers and function in @write_functions and caller not in @allowed and file not in @allowed_paths
      end)

    assert violations == [], "Lifecycle write bypasses TicketTransition: #{inspect(violations)}"
  end

  test "dynamic tracker dispatch cannot bypass the transition owner" do
    violations = for path <- Path.wildcard("lib/**/*.ex"), path not in @allowed_paths, not adapter_path?(path), dynamic_tracker_apply?(read_source!(path)), do: path
    assert violations == [], "Dynamic tracker apply bypasses TicketTransition: #{inspect(violations)}"
  end

  test "an injected tracker module cannot write labels outside the transition owner" do
    violations = for path <- Path.wildcard("lib/**/*.ex"), path not in @allowed_paths, not adapter_path?(path), dynamic_receiver_write?(read_source!(path)), do: path
    assert violations == [], "Injected tracker write bypasses TicketTransition: #{inspect(violations)}"
  end

  # Reads alias-resolved remote calls from the compiled beams on disk. Mix.Tasks.Xref.calls/0
  # resolves each module through :code.which/1, which returns :cover_compiled under
  # `mix test --cover`, so it silently returns no calls in the coverage CI shards.
  defp compiled_calls do
    for beam <- Path.wildcard(Path.join(Mix.Project.compile_path(), "*.beam")),
        {:ok, {module, [debug_info: {:debug_info_v1, backend, data}]}} <- [:beam_lib.chunks(String.to_charlist(beam), [:debug_info])],
        {:ok, %{definitions: definitions, file: file}} <- [backend.debug_info(:elixir_v1, module, data, [])],
        {_function, _kind, meta, clauses} <- definitions,
        call <- clause_calls(module, definition_file(meta, file), clauses),
        do: call
  end

  defp definition_file(meta, file) do
    case Keyword.fetch(meta, :file) do
      {:ok, {meta_file, _line}} -> Path.relative_to_cwd(meta_file)
      :error -> Path.relative_to_cwd(file)
    end
  end

  defp clause_calls(module, file, clauses) do
    # Clauses are {meta, args, guards, body} tuples, which Macro.prewalk/3 does not descend into.
    {_, calls} =
      Macro.prewalk(Enum.map(clauses, fn {_meta, args, guards, body} -> [args, guards, body] end), [], fn
        {{:., _, [callee, function]}, _, args} = node, calls when is_atom(callee) and is_atom(function) and is_list(args) ->
          {node, [%{callee: {callee, function, length(args)}, caller_module: module, file: file} | calls]}

        node, calls ->
          {node, calls}
      end)

    calls
  end

  defp dynamic_receiver_write?(source) do
    {_, found?} =
      source
      |> Code.string_to_quoted!()
      |> Macro.prewalk(false, fn
        {{:., _, [receiver, function]}, _, [_ | _]} = node, found when function in @write_functions ->
          {node, found or not match?({:__aliases__, _, _}, receiver)}

        node, found ->
          {node, found}
      end)

    found?
  end

  defp adapter_path?(path) do
    path in [
      "lib/aiur/tracker.ex",
      "lib/aiur/github/tracker.ex",
      "lib/aiur/github/client.ex",
      "lib/aiur/github/issue_state.ex",
      # Writes the derived status:* label for GitHub.Tracker or under TicketTransition.with_writer.
      "lib/aiur/github/status_labels.ex",
      "lib/aiur/memory/tracker.ex",
      "lib/aiur/linear/tracker.ex",
      "lib/aiur/orchestrator/ticket_transition.ex"
    ]
  end

  defp dynamic_tracker_apply?(source) do
    ast = Code.string_to_quoted!(source)

    {_, aliases} =
      Macro.prewalk(ast, MapSet.new([:Tracker, :GitHubTracker, :IssueState]), fn
        {:alias, _, [{:__aliases__, _, parts}, [as: {:__aliases__, _, [name]}]]} = node, names ->
          names = if Module.concat(parts) in @writers, do: MapSet.put(names, name), else: names
          {node, names}

        node, names ->
          {node, names}
      end)

    {_, found?} =
      Macro.prewalk(ast, false, fn
        {:apply, _, [{:__aliases__, _, parts} | _]} = node, found ->
          {node, found or tracker_alias?(parts, aliases)}

        {{:., _, [{:__aliases__, _, [:Kernel]}, :apply]}, _, [{:__aliases__, _, parts} | _]} = node, found ->
          {node, found or tracker_alias?(parts, aliases)}

        node, found ->
          {node, found}
      end)

    found?
  end

  defp tracker_alias?(parts, aliases), do: Module.concat(parts) in @writers or MapSet.member?(aliases, List.last(parts))

  # `File.read!/1` queues on the VM-wide file server, which async source scans
  # saturate in CI; `:prim_file` reads in the calling process instead.
  defp read_source!(path) do
    {:ok, source} = :prim_file.read_file(path)
    source
  end
end
