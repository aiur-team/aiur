declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}

declare module 'virtual:aiur-guides' {
  import type { Component } from 'vue'
  const load: Record<string, () => Promise<{ default: Component }>>
  export default load
}

declare module 'virtual:aiur-api' {
  type Entry = {
    name: string
    kind: string
    line: number
    summary: string
    signature: string
    parameters?: [string, string][]
    returns?: string
    throws?: string[]
  }
  export type ApiFile = { path: string, entries: Entry[] }
  const owners: Record<string, { count: number, load(): Promise<{ default: ApiFile[] }> }>
  export default owners
}
