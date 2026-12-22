// Keys survive Vue replacing a link with a full guide (and back again).
type Play = (focus?: HTMLElement | null) => void
const active = new Set<Animation>()
const easing = 'cubic-bezier(.25,.64,.25,1)'
const translate = (x: number, y: number) => `translate3d(${x}px,${y}px,0)`
const visible = (r: DOMRect) => r.bottom > 0 && r.top < innerHeight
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
  })).filter(card => card.rect.width && card.rect.height)
}

type Card = ReturnType<typeof measure>[number]

function move(el: Element, frames: Keyframe[], duration: number, pseudoElement?: string) {
  const animation = el.animate(frames,{duration,easing,pseudoElement})
  active.add(animation)
  animation.oncancel = animation.onfinish = () => active.delete(animation)
  return animation
}

// Clip the opening article at its real type size. Stop just below the fold
// so long Agent references open at the same pace as short guides.
function reveal(from: DOMRect, to: DOMRect) {
  const inset = (width: number, height: number, radius: number) =>
    `inset(0 ${Math.max(0,to.width - width)}px ${Math.max(0,to.height - height)}px 0 round ${radius}px)`
  return [inset(from.width,from.height,12),inset(to.width,innerHeight + 64,18)]
}

function selected({el,rect:to,expanded}: Card, from: DOMRect | undefined, duration: number) {
  const token = String(revision)
  el.dataset.guideMoving = token
  const start: Keyframe = {transform:from ? translate(from.left - to.left,from.top - to.top) : translate(0,7)}
  const end: Keyframe = {transform:translate(0,0)}
  if (from && expanded) [start.clipPath,end.clipPath] = reveal(from,to)
  if (from && !expanded && typeof KeyframeEffect !== 'undefined' && 'pseudoElement' in KeyframeEffect.prototype) {
    // Only the backdrop shrinks. The returning link stays legible and live.
    const sx = from.width / to.width, sy = Math.min(from.height,innerHeight + 64) / to.height
    move(el,[{opacity:.55,transform:`scale(${sx},${sy})`},{opacity:0,transform:'scale(1)'}],duration,'::before')
  }
  const flight = move(el,[start,end],duration)
  const settle = () => {
    if (el.dataset.guideMoving === token) delete el.dataset.guideMoving
  }
  flight.finished.then(settle,settle)

  // The heading identifies the card immediately. Ease supporting copy into
  // place in reading order, with no delay or shared invisible frame.
  const parts = expanded
    ? ['.agent-reference', '.guide-intro .facts', '.installation, .guide-summary', '.guide-features, .guide-intro + *']
    : [':scope > h3, :scope > .card-mark', ':scope > p, :scope > .audit-strip']
  parts.forEach((selector,index) => {
    for (const part of el.querySelectorAll(selector)) {
      move(part, index === 0 ? [{opacity:.76},{opacity:1}] : [
        {opacity:.6 - index * .1,transform:translate(0,3 * index)},
        {opacity:1,transform:translate(0,0)}
      ], duration * (.55 + index * .14))
    }
  })
}

// Keep whole rows together. Rows beyond a long guide leave at the viewport
// edge, then rejoin the returning card when the guide closes.
function neighbor({el,rect:to}: Card, from: DOMRect, target: Card, anchor: DOMRect, duration: number) {
  const returning = !target.expanded && from.top >= innerHeight
  const dy = returning ? anchor.top - target.rect.top : from.top - to.top
  if (!visible(to) && !visible(from) && !(returning && to.top + dy < innerHeight)) return
  const dx = returning ? 0 : from.left - to.left
  const edge = Math.min(target.rect.bottom,target.rect.top + innerHeight + 64)
  const endY = target.expanded && to.top > innerHeight ? Math.min(0,dy + edge - anchor.bottom) : 0
  if (Math.abs(dy - endY) < .5 && Math.abs(dx) < .5 && !returning) return
  const start: Keyframe = {opacity:returning ? .5 : 1,transform:translate(dx,dy)}
  const end: Keyframe = {opacity:1,transform:endY ? translate(dx,endY) : translate(0,0)}
  if (!returning && from.width < to.width - 1) {
    start.clipPath = `inset(0 ${to.width - from.width}px 0 0 round 12px)`
    end.clipPath = endY ? start.clipPath : 'inset(0 round 12px)'
  }
  move(el,[start,end],duration)
}

// Measure both layouts in viewport coordinates around Vue's update and
// navigation's focus/scroll restoration. Interruptions start from live positions.
export function beginGuideMotion(trigger?: HTMLElement | null): Play {
  const enabled = typeof window !== 'undefined' && typeof Element.prototype.animate === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const before = enabled ? measure() : []
  cancelGuideMotion()
  const token = revision
  const first = new Map(before.map(card => [card.key, card]))
  const opened = before.find(card => card.expanded)
  const source = trigger?.closest<HTMLElement>('.atlas-card')?.dataset.guideKey

  return focus => {
    if (!before.length || token !== revision) return
    const after = measure()
    const next = after.find(card => card.expanded)
    const destination = focus?.closest<HTMLElement>('.atlas-card')?.dataset.guideKey
    const target = next ?? after.find(card => card.key === (destination ?? opened?.key))
    // Sidebar and history jumps can span many screens. Keep them in place.
    const origin = next ? first.get(source ?? next.key) : opened
    const local = !next || !opened || source
    const anchor = local && origin && target && visible(origin.rect) && visible(target.rect) && origin.rect.top >= 0
      ? origin.rect : undefined
    const duration = anchor ? next ? 455 : 385 : 310
    for (const card of after) {
      const prior = first.get(card.key)
      if (card === target && visible(card.rect)) selected(card,anchor,duration)
      else if (anchor && target && prior && !prior.expanded) neighbor(card,prior.rect,target,anchor,duration)
      else if (visible(card.rect)) move(card.el,[
        {opacity:.65,transform:translate(0,7)},{opacity:1,transform:translate(0,0)}
      ],duration)
    }
  }
}
