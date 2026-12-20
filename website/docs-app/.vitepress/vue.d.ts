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
