# Fragment of the assembled `gh` guard (Aiur.AgentGitHubGuard.Script); not a standalone script.
if [ "$command_key" = "issue create" ]; then
  if [ -z "$agent_quota_dir" ] ||
     ! { mkdir -p "$agent_quota_dir" && printf '%s\t%s\t%s\n' "$(date -u +%FT%TZ)" "$consumer" 'legacy gh issue create has no native find receipt' >> "$agent_quota_dir/ticket-intake-bypass.tsv"; }; then
    printf '%s\n' 'aiur: refusing GitHub issue creation without a native intake receipt or a bypass record' >&2
    exit 78
  fi
fi
