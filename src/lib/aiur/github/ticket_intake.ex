defmodule Aiur.GitHub.TicketIntake do
  @moduledoc "Checks a ticket proposal against overlap findings before the host writes to GitHub."

  alias Aiur.GitHub.{IssueCreation, TicketIntakeRequest, TicketIntakeUpdate}

  @policy_path Path.expand("../../../priv/ticket_intake_policy.json", __DIR__)
  @external_resource Path.relative_to(@policy_path, File.cwd!(), force: true)
  @policy @policy_path |> File.read!() |> Jason.decode!() |> Map.fetch!("outcomes")
  @receipt_salt "aiur-ticket-intake-v1"
  @receipt_max_age_seconds 300

  @type operation :: :find | :create | :update
  @type candidate :: %{
          required(:repository) => String.t(),
          required(:number) => pos_integer(),
          optional(atom()) => term()
        }
  @type proposal :: %{repository: String.t(), title: String.t(), body: String.t(), labels: [String.t()], paths: [String.t()]}
  @type review :: %{matches: [candidate()], receipt: String.t()}

  @doc "Runs a request using a repository supplied by the host."
  @spec run_request(map(), String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def run_request(params, repository, opts) do
    with {:ok, operation, proposal, selection} <- TicketIntakeRequest.decode(params, repository) do
      run(operation, proposal, Keyword.merge(opts, selection))
    end
  end

  @doc """
  Runs the find, create, or update operation. The host supplies repository-scoped
  lookup and write functions and a trusted actor and receipt signing key.
  """
  @spec run(operation(), proposal(), keyword()) :: {:ok, map()} | {:error, term()}
  def run(operation, proposal, opts) when operation in [:find, :create, :update] do
    with {:ok, matches} <- lookup(proposal, opts) do
      key = Keyword.fetch!(opts, :signing_key)
      fingerprint = fingerprint(proposal, Keyword.fetch!(opts, :actor), matches)
      review = %{matches: matches, receipt: Plug.Crypto.sign(key, @receipt_salt, fingerprint)}
      receipt = receipt_status(opts[:receipt], key, fingerprint)
      target = Enum.find(matches, &({&1.repository, &1.number} == opts[:target]))
      reason = reason(opts[:reason])
      outcome = Map.fetch!(@policy, "#{operation}/#{receipt}/#{candidate_status(matches, target)}/#{reason_status(reason)}")
      apply_outcome(outcome, proposal, target, reason, review, opts)
    end
  end

  defp lookup(proposal, opts) do
    search = Keyword.fetch!(opts, :lookup)

    case search.(proposal) do
      {:ok, matches} when is_list(matches) -> {:ok, Enum.sort_by(matches, &{&1.repository, &1.number})}
      {:error, reason} -> {:error, {:lookup_unavailable, reason}}
    end
  end

  defp fingerprint(proposal, actor, matches) do
    :crypto.hash(:sha256, :erlang.term_to_binary({proposal, actor, matches}, [:deterministic]))
  end

  defp receipt_status(nil, _key, _fingerprint), do: :missing

  defp receipt_status(token, key, fingerprint) do
    case Plug.Crypto.verify(key, @receipt_salt, token, max_age: @receipt_max_age_seconds) do
      {:ok, ^fingerprint} -> :current
      _error -> :changed
    end
  end

  defp candidate_status([], _target), do: :none
  defp candidate_status(_matches, nil), do: :unselected
  defp candidate_status(_matches, _target), do: :selected

  defp reason(value) when is_binary(value) do
    case String.trim(value) do
      "" -> nil
      text -> if String.downcase(text) != "no match", do: text
    end
  end

  defp reason(_value), do: nil
  defp reason_status(nil), do: :missing
  defp reason_status(_reason), do: :different

  defp apply_outcome("show_matches", _proposal, _target, _reason, review, _opts), do: {:ok, review}

  defp apply_outcome("create_no_match", proposal, _target, _reason, _review, opts), do: create(proposal, "no match", opts)
  defp apply_outcome("create_with_reason", proposal, _target, reason, _review, opts), do: create(proposal, reason, opts)

  defp apply_outcome("update_existing", proposal, target, _reason, _review, opts) do
    update = Keyword.get(opts, :update, &TicketIntakeUpdate.update(&1, &2, opts))
    update.(target, proposal)
  end

  defp apply_outcome(refusal, _proposal, _target, _reason, review, _opts), do: {:error, {:intake_refused, refusal, review}}

  defp create(proposal, reason, opts) do
    create = Keyword.get(opts, :create, &IssueCreation.post_reviewed(&1, &2, opts))
    create.(proposal, reason)
  end
end
