// Editorial targets for the operation shown, never an availability or permission check.
// See launch/PROVIDERS.md for coding routes and integration/VOICE.md for voice capabilities.
const coding = [
  ['claude', 'Claude Code', 'Headless or interactive sessions'],
  ['codex', 'Codex', 'Coding sessions through the app server'],
  ['meta', 'Meta Muse', 'Muse Spark through its own adapter'],
  ['kimi', 'Kimi', 'Kimi coding sessions'],
  ['deepseek', 'DeepSeek', 'Direct API with an explicit model'],
  ['openrouter', 'OpenRouter', 'A selected model through the broker']
]
const github = ['github', 'GitHub', 'Authorized repository requests']
const realtime = ['openai', 'OpenAI', 'Two-way voice through Realtime']

// List a provider only where this component integrates with its API or owns route selection.
// Clients such as Dashboard and Chat do not inherit providers from the components they call.
const targets = new Map([
  ['BO-01', coding],
  ['BO-02', [github]],
  ['BO-07', [
    ['github', 'GitHub', 'Read issues and check available actions'],
    ['linear', 'Linear', 'Read issues by stable ID']
  ]],
  ['BO-17', [['github', 'GitHub', 'Repository events and reconciliation']]],
  ['BO-23', [
    ['codex', 'Codex', 'Account usage windows'],
    ['claude', 'Claude Code', 'Account usage when available'],
    ['deepseek', 'DeepSeek', 'Direct account balance'],
    ['openrouter', 'OpenRouter', 'Broker balance']
  ]],
  ['BO-24', coding],
  ['BO-69', [
    ['apple', 'Apple', 'Push notifications through APNs'],
    ['firebase', 'Firebase', 'Push notifications through FCM']
  ]],
  ['BO-72', [['elevenlabs', 'ElevenLabs', 'Streaming transcription with Scribe']]],
  ['BO-73', [['elevenlabs', 'ElevenLabs', 'Text-to-speech playback and narration']]],
  ['BO-74', [
    ['elevenlabs', 'ElevenLabs', 'Dictation, playback, conversation and quota'],
    realtime
  ]],
  ['BO-75', [
    ['elevenlabs', 'ElevenLabs', 'Two-way voice through Agents'],
    realtime
  ]]
])

export function plannedProviders(id) {
  return targets.get(id)?.map(([mark, name, use]) => ({mark, name, use}))
}
