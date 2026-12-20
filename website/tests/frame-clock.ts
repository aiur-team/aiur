import type { Page } from '@playwright/test'

// Step the real frame callbacks in a batch so slow painters cannot advance
// the factory between a click and its assertions. Web Animations stay native.
export type FrameClock=typeof window & {advanceFrames(ms:number):void}
export async function controlFrames(page:Page){
  await page.addInitScript(()=>{
    const pending=new Map<number,FrameRequestCallback>()
    let id=0,time=0
    window.requestAnimationFrame=fn=>{pending.set(++id,fn);return id}
    window.cancelAnimationFrame=key=>{pending.delete(key)}
    const clock=window as FrameClock
    clock.advanceFrames=ms=>{
      const end=time+ms
      while(time<end){
        time=Math.min(end,time+80)
        const frame=[...pending.values()]
        pending.clear()
        for(const fn of frame)fn(time)
      }
    }
  })
  return (ms:number)=>page.evaluate(n=>(window as FrameClock).advanceFrames(n),ms)
}
