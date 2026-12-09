defmodule VoiceConverse.Provider.OpenAIRealtime.PCM do
  @moduledoc false

  # Linear 3:2 interpolation; retain incomplete pairs across websocket chunks.
  @spec convert(String.t(), binary()) :: {:ok, String.t(), binary()} | {:error, :invalid_audio}
  def convert(base64, tail) do
    with {:ok, pcm} <- Base.decode64(base64),
         true <- rem(byte_size(pcm), 2) == 0 do
      {output, tail} = upsample(tail <> pcm, [])
      {:ok, Base.encode64(output), tail}
    else
      _ -> {:error, :invalid_audio}
    end
  end

  @spec output(String.t(), VoiceConverse.Events.AgentAudio.format(), {binary(), non_neg_integer()}) ::
          {:ok, String.t(), {binary(), non_neg_integer()}} | {:error, :invalid_audio}
  def output(base64, format, {tail, phase}) do
    with {:ok, pcm} <- Base.decode64(base64),
         true <- rem(byte_size(pcm), 2) == 0 do
      case format do
        :pcm_24000 -> {:ok, base64, {<<>>, 0}}
        :pcm_16000 -> output_samples(tail <> pcm, phase, 2, 3)
        :pcm_44100 -> output_samples(tail <> pcm, phase, 147, 80)
      end
    else
      _ -> {:error, :invalid_audio}
    end
  end

  defp output_samples(pcm, phase, target, source) do
    {chunks, tail, phase} = interpolate(pcm, phase, target, source, [])
    {:ok, chunks |> Enum.reverse() |> IO.iodata_to_binary() |> Base.encode64(), {tail, phase}}
  end

  defp interpolate(<<a::little-signed-16, b::little-signed-16, _::binary>> = pcm, phase, target, source, acc)
       when phase < target do
    sample = div(a * (target - phase) + b * phase, target)
    interpolate(pcm, phase + source, target, source, [<<sample::little-signed-16>> | acc])
  end

  defp interpolate(<<_::16, rest::binary>>, phase, target, source, acc) when phase >= target,
    do: interpolate(rest, phase - target, target, source, acc)

  defp interpolate(tail, phase, _target, _source, acc), do: {acc, tail, phase}

  defp upsample(<<a::little-signed-16, b::little-signed-16, c::little-signed-16, rest::binary>>, chunks) do
    first = div(2 * b + c, 3)
    middle = div(a + 2 * b, 3)

    upsample(<<c::little-signed-16, rest::binary>>, [
      <<a::little-signed-16, middle::little-signed-16, first::little-signed-16>> | chunks
    ])
  end

  defp upsample(tail, chunks), do: {chunks |> Enum.reverse() |> IO.iodata_to_binary(), tail}
end
