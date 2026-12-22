// Editorial guidance for the plan, component guides and handoff. No runtime discovery.
export const providerNotes: Record<string, string> = {
  'BO-01': 'Use reserveAttempt before run. Bind the attempt to one local, gateway or hosted session, account and role. Reuse aiur-claude for authorized headless Claude. Recover without sending another prompt. Report uncertainty if no original record survives.',
  'BO-13': 'Check the real execution host and granted tools. Local Claude, a Claude Cloud session and a brokered model have different boundaries. Decline an unproved isolation requirement before sending work.',
  'BO-15': 'A provider question can open a Request. Record one authorized Command even after the worker exits. BO-50 checks consumption separately when a reply is forwarded. An unavailable question channel grants no approval.',
  'BO-20': 'Check this operation on this session. Probe turn input, interruption, tool access, recovery and idle wake separately. Verify both directions. A connected channel or model name cannot prove any of them.',
  'BO-21': 'Reuse the selected route and account reference. Keep provider settings with their package and secrets on the execution host. A provider choice cannot grant tools, remote access or fallback billing.',
  'BO-22': 'Keep the requested route, resolved model, billed provider and attempt distinct. Deduplicate repeated receipts. Missing usage stays unknown. Direct DeepSeek and DeepSeek via OpenRouter charge different accounts.',
  'BO-23': 'Read only supported account meters. One Muse login cannot represent several accounts. Keep a broker balance separate from any upstream quota and report unavailable or stale readings explicitly.',
  'BO-24': 'Register approved model, account, transport and billing combinations. Resolve model and effort per field before ranking eligible routes for the verified host. A new chat can use another login. Runner binds host and route for the current attempt. Use OpenRouter for an explicit Google Neon request through that broker. Never silently switch direct Kimi or DeepSeek billing. Explain exclusions and recheck the selected route before launch.',
  'BO-25': 'Authorize and reserve spend for the effective route and account. An ambiguous launch keeps its reservation pending reconciliation. Recheck the budget before any separately authorized fallback.',
  'BO-41': 'Supply pinned instructions for the selected client. Verify installed files by digest after a native install. BO-01 checks delivery to the active session before the first turn and again on resume.',
  'BO-48': 'Show the effective route, account alias and verified capabilities. Distinguish a live worker, a resumable conversation and a connected chat. Render saved evidence without waking the provider or polling on every view.',
  'BO-49': 'Use native direct messages or the approved Runner handle when sufficient. Keep shared membership and cursors in Khala. Reuse the plugin where available. A connected member can represent several sessions. Never launch aiur-claude just to join a channel.',
  'BO-50': 'Verify the intended recipient and consuming turn. A queued Claude steer, a Khala post and an armed listener each prove different things. After lost acknowledgement, reconcile the original message before retrying.',
  'BO-51': 'Normalize provider events once at the adapter. Keep the source session, ordered cursor and redacted evidence. A transcript can show the answer even when the worker exit is unknown.',
  'BO-54': 'Support a subscription-only installation. Verify the effective billing route. Distinguish a missing operation from denied access. Never install every provider or start a paid turn just to list options.',
  'BO-60': 'Use the existing session and delivery receipt. Explain when input can reach only the next turn. Show a pending message until the targeted worker consumes it.',
  'BO-75': 'Check Gemini Live and cascade adapter availability for voice. Neither a voice preference nor a successful conversation establishes a Google coding route.',
  'BO-77': 'Exercise each claimed operation with a real consumer and a negative fixture. Repeat after a provider upgrade. Keep direct, brokered, headless and interactive routes distinct even when the model matches.'
}

// Additional terms for directory search, never an allowlist or a statement of parity.
export const providerTerms: Record<string, string> = {
  'BO-01': 'Codex Cloud subscription hosted Claude Code Claude REPL aiur-claude Meta Facebook Muse Spark Kimi Moonshot DeepSeek OpenRouter Google Antigravity ACP Gemini 4 Neon',
  'BO-16': 'Khala channel events',
  'BO-18': 'Khala channel triggers',
  'BO-20': 'Claude Code Codex Cloud subscription cross-session messaging Khala MCP ACP',
  'BO-24': 'Model Registry Provider Selection Login Profiles multi-account route priority Smart complexity effort Fable Opus latest Codex Claude Muse Spark Kimi Moonshot DeepSeek OpenRouter Google Gemini 4 Neon',
  'BO-49': 'Khala Claude Code Claude Cloud channels audience groups embedded chat timeline end-to-end encryption',
  'BO-50': 'Khala Claude Code Claude Cloud listener settings steer sync async mute',
  'BO-75': 'Gemini Live'
}

// Deep links from owners to one shared study. These are consumer checks, never import edges.
export const khalaSections: Record<string, string> = {
  'BO-01':'provider-and-message-exceptions', 'BO-03':'one-event-three-decisions',
  'BO-14':'where-the-pieces-belong', 'BO-15':'one-event-three-decisions', 'BO-16':'sending-message-bus-events',
  'BO-18':'two-failures-to-catch', 'BO-20':'provider-and-message-exceptions',
  'BO-36':'where-the-pieces-belong', 'BO-47':'a-reusable-chat-view',
  'BO-49':'channels-as-a-subcomponent', 'BO-50':'one-listener-contract',
  'BO-58':'a-reusable-chat-view', 'BO-60':'a-reusable-chat-view',
  'BO-66':'one-event-three-decisions', 'BO-77':'upgrade-sequence'
}
