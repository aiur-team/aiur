const el = id => document.getElementById(id)
const theme = el('theme')
theme.onclick = () => {
  const light = document.documentElement.classList.toggle('light')
  theme.textContent = light ? 'Dark mode' : 'Light mode'
}
const response = await fetch('/images/gateway.svg')
if (!response.ok) throw Error('Gateway SVG unavailable')
const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement
el('mark').append(document.importNode(svg, true))
const hinges = document.querySelectorAll('.gw-hinge'), diamond = document.querySelector('.gw-core')
const meter = el('state'), motion = matchMedia('(prefers-reduced-motion: reduce)')
const controls = [...el('controls').querySelectorAll('button')]
let mode = 'offline', lastState = '', frame = 0, last = 0, amount = 0, bob = 0, phase = 0, time = 0
for (const node of [...hinges, diamond]) node.style.animation = 'none'
const ease = x => .5 - Math.cos(x * Math.PI) / 2
function render() {
  const online = amount === 1
  const label = online ? 'Online' : !amount ? 'Offline' : mode === 'offline' || time > 9.6 ? 'Closing' : 'Opening'
  if (lastState !== label) {
    meter.textContent = lastState = label
    meter.toggleAttribute('data-online', online)
  }
  for (const node of hinges) node.style.transform = 'rotate(' + -43 * ease(amount) + 'deg)'
  diamond.style.transform = 'translateY(' + -64 * bob + 'px)'
}
function tick(now) {
  const dt = last ? Math.min((now - last) / 1000, .08) : 0
  last = now
  if (mode === 'loop') time = (time + dt) % 12
  const opening = mode === 'online' || (mode === 'loop' && time >= 1.2 && time < 9.6)
  if (opening && amount === 1) {
    phase = (phase + dt / 3.6) % 1
    bob = ease(2 * phase)
  } else {
    amount = Math.max(0, Math.min(1, amount + (opening ? dt : -dt) / 1.2))
    phase = 0
    bob = Math.max(0, bob - dt / .65)
  }
  render()
  if (mode !== 'offline' || amount) frame = requestAnimationFrame(tick)
}
function select(value) {
  mode = value
  for (const button of controls) button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
  cancelAnimationFrame(frame)
  if (motion.matches && mode !== 'loop') {
    amount = Number(mode === 'online')
    bob = 0
    return render()
  }
  last = 0
  if (mode === 'loop') time = amount ? 1.2 + amount * 1.2 : 0
  frame = requestAnimationFrame(tick)
}
for (const button of controls) button.onclick = () => select(button.dataset.mode)
motion.onchange = () => select(motion.matches ? 'offline' : 'loop')
select(motion.matches ? 'offline' : 'loop')
