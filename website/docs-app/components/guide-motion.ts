// Keys survive Vue replacing a link with a full guide (and back again).
type Play = (focus?: HTMLElement | null) => void
const active = new Set<Animation>()
const easing = 'cubic-bezier(.22,.78,.21,1)'
let revision = 0

export function cancelGuideMotion() {
  revision++
  for (const animation of active) animation.cancel()
  active.clear()
}

function measure() {
  return Array.from(document.querySelectorAll<HTMLElement>('#browse [data-guide-key]'), el => ({
    el, key: el.dataset.guideKey!, rect: el.getBoundingClientRect(),
    expanded: el.classList.contains('expanded-guide')
  }))
}

function move(el: Element, frames: Keyframe[], timing: KeyframeAnimationOptions, finish?: () => void) {
  const animation = el.animate(frames, timing)
  active.add(animation)
  animation.oncancel = animation.onfinish = () => {
    active.delete(animation)
    finish?.()
  }
}

// Capture just before the selection changes. Play immediately after Vue lays
// out the new cards and navigation restores focus and scroll, before paint.
export function beginGuideMotion(trigger?: HTMLElement | null): Play {
  const enabled = typeof window !== 'undefined' && typeof Element.prototype.animate === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // Interruptions should start from what is on screen, before cancelling.
  const before = enabled ? measure() : []
  cancelGuideMotion()
  const token = revision
  const first = new Map(before.map(card => [card.key, card]))
  const opened = before.find(card => card.expanded)
  const source = trigger?.closest<HTMLElement>('[data-guide-key]')?.dataset.guideKey

  return focus => {
    if (!before.length || token !== revision) return
    const destination = focus?.closest<HTMLElement>('[data-guide-key]')?.dataset.guideKey
    const visible = (r: DOMRect) => r.bottom > -32 && r.top < window.innerHeight + 32
    const play: (() => void)[] = []
    for (const { el, key, rect: to, expanded } of measure()) {
      // Search results use tool keys, while details belong to their group.
      const prior = first.get(key) ?? (expanded && source ? first.get(source) : key === destination ? opened : undefined)
      if (!prior) continue
      const from = prior.rect
      if (!from.width || !from.height || !to.width || !to.height || (!visible(from) && !visible(to))) continue
      const x = from.left - to.left, y = from.top - to.top
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(from.width - to.width), Math.abs(from.height - to.height)) < .5) continue
      const sx = from.width / to.width, sy = from.height / to.height
      const selected = expanded || prior.expanded
      play.push(() => {
        if (selected) el.dataset.guideMoving = String(token)
        move(el, [
          { transform: `translate3d(${x}px,${y}px,0) scale(${sx},${sy})`, transformOrigin: '0 0' },
          { transform: 'translate3d(0,0,0) scale(1,1)', transformOrigin: '0 0' }
        ], {duration: 400, easing}, () => {
          if (el.dataset.guideMoving === String(token)) delete el.dataset.guideMoving
        })
        if (!selected || (Math.abs(sx - 1) < .01 && Math.abs(sy - 1) < .01)) return
        // Fade the new text in once the shape has almost settled. No per-frame
        // reflow, inverse scaling of a long article or copies of interactive UI.
        for (const child of el.querySelectorAll(expanded ? ':scope > .user-guide > .agent-reference' : ':scope > *')) {
          move(child, [{opacity:0}, {opacity:1}], {
            duration: expanded ? 220 : 155, delay: expanded ? 125 : 235, fill:'backwards', easing:'ease-out'
          })
        }
      })
    }
    // Batch all geometry reads ahead of all writes. No clones or fixed layers.
    for (const start of play) start()
  }
}
