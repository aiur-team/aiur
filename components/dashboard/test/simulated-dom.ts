import type { TestContext } from 'node:test'

// The browser is simulated. Exercise the actual Build renderer, callbacks and abort signals.
class Item extends EventTarget {
  children: Item[] = []
  dataset = {}
  style = { removeProperty(){}, setProperty(){} }
  attrs = new Map<string,string>()
  classList = { toggle(){}, add(){}, remove(){} }
  className = ''
  textContent = ''
  disabled = false
  title = ''
  parent?: Item
  onclick?: () => void
  get content() { return {firstElementChild:new Item()} }
  append(...items:Item[]) { for (const item of items) item.parent=this; this.children.push(...items) }
  prepend(...items:Item[]) { for (const item of items) item.parent=this; this.children.unshift(...items) }
  remove() { if (this.parent) this.parent.children=this.parent.children.filter(item=>item!==this) }
  replaceChildren(...items:Item[]) { this.children=[];this.append(...items) }
  setAttribute(key:string,value:string) { this.attrs.set(key,value) }
  removeAttribute(key:string) { this.attrs.delete(key) }
  querySelector(){ return null }
  all(): Item[] { return [this,...this.children.flatMap(child=>child.all())] }
}

/** Set up a scoped Build DOM and restore the test environment after this case. */
export function simulatedDOM(t:TestContext) {
  const globals = {
    document:Object.assign(new EventTarget(),{createElement:()=>new Item()}),
    window:{setTimeout},HTMLElement:Item,matchMedia:()=>new EventTarget(),
    ResizeObserver:class { observe(){} disconnect(){} },
  }
  for (const [name,value] of Object.entries(globals)) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{if(old) Object.defineProperty(globalThis,name,old); else Reflect.deleteProperty(globalThis,name)})
  }
  return new Item()
}
