export type Request = Readonly<{
  target: string
  requires: readonly string[]
  uncertainAttempt?: string
}>

export type Route = Readonly<{
  id: string
  kind: 'native' | 'bridge'
  target: string
  allowed: boolean
  replies: boolean
  offers: readonly string[]
}>

export type Decision =
  | { action: 'choose', id: string }
  | { action: 'unavailable' }
  | { action: 'reconcile', attempt: string }

export type ChooseRoute = (request: Request, routes: readonly Route[]) => Decision
