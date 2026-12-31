// This browser adapter belongs to the test host. Neither installed module is edited.
import { advance, blur as release } from '@fixture/controls'
import { play } from '@fixture/player'

const byId = id => document.getElementById(id)
const mode = new URL(location.href).searchParams.get('mode')
const pilot = byId('pilot'), fire = byId('fire')
let pressed = false, x = 4, previous = null, frames = 0, left = 0, pending = false
const logged = []
function draw() {
  byId('ship').setAttribute('transform','translate('+40*x+' 0)')
  byId('stage').dataset.firing = String(pressed)
  fire.setAttribute('aria-pressed',String(pressed))
  byId('position').textContent = 'Position '+x
  byId('status').textContent = document.activeElement===byId('pause') && !pressed ? 'Paused' : pressed ? 'Firing' : 'Ready'
  document.body.dataset.frames = String(frames)
  document.body.dataset.left = String(left)
  document.body.dataset.trace = JSON.stringify(logged)
}
function tick(frame) {
  // Model a duplicate read in one browser frame. Report both results to the observer.
  const pair=[]
  for (let i=0;i<2;i++) {
    if (mode==='combined') {
      const answer = play({ x, frame, previous, pressed })
      x = answer.x
      pressed = answer.pressed
    } else {
      x = advance(x,frame,mode==='forget' ? null : previous)
    }
    pair.push([x,pressed])
    previous=frame
  }
  frames++
  logged.push(pair)
  pending=false
  draw()
}
function move() {
  if (!pending && x < 15) {
    pending=true
    requestAnimationFrame(tick)
  }
}
pilot.addEventListener('keydown', e=>{
  if (e.code==='ArrowRight') {
    e.preventDefault()
    if (!e.repeat) move()
  }
  if (e.code==='Space') {
    e.preventDefault()
    pressed=true
    draw()
  }
})
pilot.addEventListener('keyup',e=>{
  if (e.code==='Space') {
    e.preventDefault()
    pressed=false
    draw()
  }
})
fire.addEventListener('click',()=>{
  fire.focus()
  pressed=!pressed
  draw()
})
byId('move').addEventListener('click',move)
byId('pause').addEventListener('focus',draw)
pilot.addEventListener('focusout',e=>{
  if (pilot.contains(e.relatedTarget)) return
  left++
  if (mode!=='skip-blur') pressed=release(pressed)
  draw()
})
byId('route').textContent = location.pathname==='/practice'?'PRACTICE':'PLAY'
draw()
document.body.dataset.ready = 'yes'
