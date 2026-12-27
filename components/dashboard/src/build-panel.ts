import type { BuildStamp, BuildView } from './build.ts'

/** @internal */
export type Saved = { stamp: BuildStamp, expiresAtMs: number }
/** @internal */
export type Reader<T> = (stamp: Readonly<BuildStamp>, signal: AbortSignal) => T | Promise<T>

/** @internal */
export function count(n: number) {
  return Number.isSafeInteger(n) && n >= 0
}

/** @internal */
export function label(s: string) {
  return typeof s === 'string' && !!s.trim()
}

/** @internal */
export function panel<T extends Saved | string>(read: Reader<T>) {
  // A render has one signal. Two slots can share a single authorized snapshot without caching across renders.
  const requests = new WeakMap<AbortSignal, Promise<T>>()
  return (render: (view: BuildView, sample: Exclude<T, string>) => HTMLElement,
    unavailable: (reason?: string) => HTMLElement) => (view: BuildView) => {
    const { root, signal } = view
    if (!view.current()) return
    signal.addEventListener('abort', () => root.replaceChildren(), { once:true })
    const request = requests.get(signal) ?? Promise.resolve().then(() => {
      if (!view.current()) throw Error('Retired render')
      return read({ ...view.stamp }, signal)
    })
    requests.set(signal, request)
    request.then(sample => {
      if (!view.current()) return
      if (typeof sample === 'string') return root.replaceChildren(unavailable(sample))
      if (!view.accepts(sample.stamp) || !count(sample.expiresAtMs) || sample.expiresAtMs < view.stamp.expiresAtMs)
        throw Error('Expired or mismatched snapshot')
      const content = render(view, sample as Exclude<T, string>)
      if (view.current()) root.replaceChildren(content)
    }).catch(() => {
      if (view.current()) root.replaceChildren(unavailable())
    })
  }
}
