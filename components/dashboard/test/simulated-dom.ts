import type { TestContext } from 'node:test'

// The browser is simulated. Exercise the actual Build renderer, callbacks and abort signals.
class Item extends EventTarget {
  children: Item[] = []
  dataset: Record<string,string> = {}
  scrollLeft=0
  scrollTop=0
  clientWidth=1200
  clientHeight=600
  scrollHeight=3600
  offsetHeight=42
  scrollTo(left:number,top:number) { this.scrollLeft=left; this.scrollTop=top }
  focus() { Object.assign(document,{activeElement:this}) }
  contains(item:Item) { return this.all().includes(item) }
  getAttribute(name:string) { return this.attrs.get(name) ?? null }
  style = { removeProperty(){}, setProperty(){} }
  attrs = new Map<string,string>()
  classList = { toggle(){}, add(){}, remove(){}, replace(){}, contains:(name:string)=>this.className.split(' ').includes(name) }
  className = ''
  textContent = ''
  disabled = false
  title = ''
  parent?: Item
  onclick?: () => void
  get ownerDocument() { return document }
  get content() { return {firstElementChild:this.sibling()} }
  // Another element of the same page, also after its globals are gone.
  sibling() { return new (this.constructor as typeof Item)() }
  append(...items:(Item|string)[]) {
    for (const item of items) {
      const child = typeof item === 'string' ? Object.assign(this.sibling(),{textContent:item}) : item
      child.parent = this
      this.children.push(child)
    }
  }
  prepend(...items:Item[]) { for (const item of items) item.parent=this; this.children.unshift(...items) }
  remove() { if (this.parent) this.parent.children=this.parent.children.filter(item=>item!==this) }
  replaceChildren(...items:Item[]) { this.children=[];this.append(...items) }
  setAttribute(key:string,value:string) { this.attrs.set(key,value) }
  removeAttribute(key:string) { this.attrs.delete(key) }
  querySelectorAll(selector:string) {
    return this.all().slice(1).filter(item=>selector.split(',').some(part=>{
      if(part==='[data-focus]')return item.dataset.focus!==undefined
      if(part==='[data-sec]')return item.dataset.sec!==undefined
      return part.startsWith('.') && part.slice(1).split('.').every(key=>item.classList.contains(key))
    }))
  }
  querySelector(selector:string){ return this.querySelectorAll(selector)[0] ?? null }
  all(): Item[] { return [this,...this.children.flatMap(child=>child instanceof Item?child.all():[])] }
}

const prepared=new WeakSet<TestContext>()

/** Set up a fresh Build DOM. The environment from before the first setup returns after this case. */
export function simulatedDOM(t:TestContext) {
  // Each page has its own element class. A change to it or its prototype ends with the page.
  class PageItem extends Item {}
  const globals = {
    document:Object.assign(new EventTarget(),{createElement:()=>new PageItem()}),
    window:{setTimeout},HTMLElement:PageItem,matchMedia:()=>new EventTarget(),
    ResizeObserver:class { observe(){} disconnect(){} },
  }
  // Node runs cleanup in the order it was added. One hook per test restores what the first setup replaced.
  if (!prepared.has(t)) {
    prepared.add(t)
    const originals=Object.keys(globals).map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)] as const)
    t.after(()=>{
      for (const [name,old] of originals) {
        if(old) Object.defineProperty(globalThis,name,old); else Reflect.deleteProperty(globalThis,name)
      }
    })
  }
  for (const [name,value] of Object.entries(globals)) Object.defineProperty(globalThis,name,{value,configurable:true})
  return new PageItem()
}
