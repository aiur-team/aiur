// The CLI table and the walkthrough share stable links, independent of example flags.
export function commandAnchor(command: string) {
  const name = command === 'aiur --help' ? 'help' : command.replace(/^aiur /, '').split(' --')[0]
  return 'command-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
}
