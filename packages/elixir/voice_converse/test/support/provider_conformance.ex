defmodule VoiceConverse.Testing.ProviderConformance do
  @moduledoc false

  defmacro conformance(provider) do
    quote do
      test "store true is refused before credential access; a missing key returns an auth error" do
        spec = VoiceConverse.Testing.OpenAIFixture.spec()

        assert {:error, %VoiceConverse.Events.Error{code: :privacy_preflight_failed, message: message}} =
                 unquote(provider).open(Map.put(spec, :store, true))

        assert message =~ "store"
        refute_received :credential_probe

        missing = %{spec | credentials: {VoiceConverse.Testing.OpenAIFixture.Credentials, :missing}}
        assert {:error, %VoiceConverse.Events.Error{code: :provider_auth}} = unquote(provider).open(missing)
        refute_received {:socket, _, _}
      end
    end
  end
end
