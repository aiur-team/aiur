apps = Mix.Dep.load_and_cache()
required = MapSet.new([:mint, :mint_web_socket, :jason, :yaml_elixir, :telemetry])
optional = MapSet.new([:bandit, :websock_adapter])
voice = Enum.find(apps, &(&1.app == :voice_converse)) || raise "voice_converse missing from dependency tree"

all_apps =
  Stream.unfold(apps, fn
    [] -> nil
    [dep | rest] -> {[dep.app], dep.deps ++ rest}
  end)
  |> Enum.concat()
  |> MapSet.new()

declared = Mix.Project.in_project(:voice_converse, voice.opts[:dest], fn _ -> Mix.Project.config()[:deps] end)
options = fn
  {_, _, opts} -> opts
  {_, _} -> []
end
actual_required = declared |> Enum.reject(&(Keyword.get(options.(&1), :optional, false))) |> Enum.map(&elem(&1, 0)) |> MapSet.new()
actual_optional = declared |> Enum.filter(&(Keyword.get(options.(&1), :optional, false))) |> Enum.map(&elem(&1, 0)) |> MapSet.new()
unless actual_required == required, do: raise("required voice_converse deps differ: #{inspect(actual_required)}")
unless actual_optional == optional, do: raise("optional voice_converse deps differ: #{inspect(actual_optional)}")
if MapSet.member?(all_apps, :aiur), do: raise("aiur app leaked into consumer dependency tree")
