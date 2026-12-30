import {repo,root,project,productProgress,activeTickets,chain,filterTasks,kinds,isKind,type Kind,type Plan,type Saved,type Ticket,type Board} from './model.js'
import {refresh,resume} from './sync.js'
import { $, $$, esc, icon, status, countDone, rate, format, ticketRelations, filters, statusChoices, kindChoices } from './ui.js'
import {milestones, table, map, drawCards, pathLight} from './graph.js'

const scope = $('#view'), dialog=$<HTMLDialogElement>('#detail'), host=document.documentElement
const inDocs = location.pathname.startsWith('/docs/') || location.hostname==='aiur.team' || window.self!==window.top
const views: Record<string,string> = {build:'Build', dag:'DAG', list:'List'}
const storage = {
  read(key:string){try{return localStorage.getItem(key)}catch{return null}},
  write(key:string,data:string){try{localStorage.setItem(key,data)}catch{}}
}
const cacheKey = 'aiur.build.status.v2' // Earlier reads discarded V1 holds.
let plan:Plan, snapshot:Saved, model:Board, visible:Ticket[], copyFrom:HTMLElement|null
let mode='build', step=0, focus=0, picked=0
let work:Kind|''=''
let group=-1, state='', query='', critical=false, frame=0, synced=false, reading=false
let attempted=0
const sourceURL=()=>repo+'/blob/'+plan.sha+'/'+root
const target=(url:string,text:string)=>`<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`
const timeTag = () => {
  const date=Date.parse(snapshot.checked)
  $('#stamp').innerHTML=`<span>${synced?'Updated':'Saved'}</span> <time datetime="${esc(snapshot.checked)}">${format(date)}</time>`
  $('#stamp').title = 'GitHub / '+new Date(date).toUTCString()
}
function theme(light:boolean){
  host.dataset.theme=light?'light':'dark'
  $('#tt').innerHTML=icon(light?'moon':'sun')
  $('#tt').ariaLabel='Switch to '+(light?'dark':'light')+' mode'
  storage.write('aiur-theme',host.dataset.theme)
}
$<HTMLAnchorElement>('#brand').href=inDocs?'/docs/v1/overview':'../#components'
$<HTMLAnchorElement>('#brand').target='_top'
$('#glass').innerHTML=icon('search',17)
$<HTMLButtonElement>('#refresh').innerHTML=icon('refresh')
$<HTMLAnchorElement>('#guide').innerHTML=icon('book')
$<HTMLAnchorElement>('#guide').target='_blank'
$<HTMLAnchorElement>('#guide').rel='noopener'
$('#expand').innerHTML=icon('full')
$('#expand').onclick=()=>window.open(location.href,'_blank','noopener')
$('#tt').onclick=()=>theme(host.dataset.theme!=='light')
theme(host.dataset.theme==='light')
addEventListener('storage',e=>{if(e.key==='aiur-theme')theme(e.newValue==='light')})

const details = $('#progress-details')
const breakdown = $('#breakdown')
function showProgress(expanded:boolean) {
  details.hidden=!expanded
  breakdown.setAttribute('aria-expanded',String(expanded))
  if(model)progressLabel()
}
showProgress(!matchMedia('(max-width: 51rem), (max-height: 42rem)').matches)
breakdown.onclick=()=>showProgress(details.hidden)

function progressLabel(){
  const total=countDone(model.data)+' / '+model.data.length+' complete'
  breakdown.textContent=details.hidden ? total : 'Progress'
  breakdown.setAttribute('aria-label','Progress · '+total)
}

function summarize(){
  const {data,groups}=model
  progressLabel()
  const {buttons,options,recheck,deferred}=statusChoices(data)
  const rollup=plan.products && productProgress(plan.products,data)
  if (plan.capstone) {
    const active=activeTickets(data,plan.capstone)
    $('#scope').textContent=`${countDone(active)} of ${active.length} active tickets complete`
  }
  $('#kinds').innerHTML=kindChoices(data)
  $('#totals').innerHTML=`<div class="completion">
    ${rollup ? `<div class="metric"><span>Components</span><b>${rollup.complete}<small> / ${rollup.total}</small></b><em>${rollup.partial} partial</em></div>
      <div class="metric"><span>Tools</span><b>${rollup.tools}<small> / ${rollup.active}</small></b>
        <em title="Phone and Watch">${rollup.deferred} deferred<span class="sr"> (Phone and Watch)</span></em></div>` : ''}
    <button class="metric summary" title="All original tickets, including ${deferred} deferred and the final report" data-status="done" aria-pressed="${state==='done'}">
      <span>Completed</span><strong>${countDone(data)}<small> / ${data.length}</small></strong><em>${rate(data)}%</em></button>
    </div>
    ${rollup ? `<p class="outside">Components and tools count all original tickets, including the final report.</p>
      <p class="outside"><b>${rollup.outside} outside this plan.</b> Verify and Donate have tools. Aiur and Updates are designs.</p>` : ''}
    <div class="stats">${buttons}</div>
    ${recheck ? `<button class="stat recheck" data-status="recheck" aria-pressed="${state==='recheck'}"
      title="${filters.recheck}" aria-label="${filters.recheck} (${recheck})">${icon('refresh',14)}<b>${recheck}</b> to recheck</button>` : ''}`
  $('#ruler').innerHTML=groups.map(g=>`<button style="flex:${g.tickets.length}" data-stage="${g.group}"
    title="${esc(g.name)} / ${countDone(g.tickets)}/${g.tickets.length}" aria-label="Show ${esc(g.name)}">
    ${g.tickets.map(t=>`<i class="${t.state}"></i>`).join('')}</button>`).join('')
  $('#milestoneCount').textContent=String(groups.length)
  const total = groups.map(g=>`<button data-stage="${g.group}" aria-current="${group===g.group}">
    <span class="stage-icon ${g.tickets.every(t=>t.state==='done')?'done':''}">${g.tickets.every(t=>t.state==='deferred')?icon('deferred',15):
      g.tickets.every(t=>t.state==='done')?icon('done',15):String(g.group+1).padStart(2,'0')}</span>
    <span>${esc(g.name)}</span><small>${countDone(g.tickets)}/${g.tickets.length}</small></button>`)
  $('#milestones').innerHTML=`<button data-stage="-1" aria-current="${group===-1}">${icon('all',17)}<span>All milestones</span><small>${data.length}</small></button>`+total.join('')
  $<HTMLSelectElement>('#stage').innerHTML='<option value="-1">Milestone</option>'+groups.map(g=>`<option value="${g.group}">${esc(g.name)}</option>`).join('')
  $<HTMLSelectElement>('#status').innerHTML='<option value="">Status</option>'+options
  $('#source').innerHTML=target(sourceURL()+'/launch/ORDER.md','Build plan / '+plan.sha.slice(0,8))+
    (inDocs?'<a href="/docs/components/dashboard" target="_top">Dashboard docs</a>':'<a href="../#build-order/BO-01">Earlier proposal</a>')
  timeTag()
}

function renderView(reset=true) {
  const top=scope.scrollTop, prev=scope.querySelector('.bo-scroll')
  const pos=prev&&{scrollLeft:prev.scrollLeft,scrollTop:prev.scrollTop}
  scope.classList.toggle('lit',!!(picked||focus))
  if (!visible.length) {
    scope.innerHTML=`<div class="empty"><strong>No tickets match.</strong><button class="chip" data-reset>Clear filters</button></div>`
    return
  }
  const style=getComputedStyle(scope)
  const w=scope.clientWidth-parseFloat(style.paddingInlineStart)-parseFloat(style.paddingInlineEnd)
  const h=scope.clientHeight-parseFloat(style.paddingBottom)
  scope.innerHTML=mode==='build'?milestones(model.groups,visible):mode==='list'?table(visible,model.by,state==='recheck'):map(visible,w,h,step,focus)
  if(mode==='build') drawCards()
  scope.scrollTop=reset?0:top
  const pan=scope.querySelector('.bo-scroll')
  if(!reset && pos && pan){ pan.scrollLeft=pos.scrollLeft;pan.scrollTop=pos.scrollTop }
  if(picked||focus)pathLight(model.by,picked||focus)
}

function render(reset=true) {
  const subset=critical?new Set(plan.critical):focus?new Set(chain(model.by,focus).keys()):null
  visible=filterTasks(model.data,{group,state,query,scope:subset,kind:work})
  $<HTMLSelectElement>('#stage').value=String(group); $<HTMLSelectElement>('#status').value=state
  if($<HTMLInputElement>('#query').value!==query)$<HTMLInputElement>('#query').value=query
  $('#critical').setAttribute('aria-pressed',String(critical))
  $('#critical').innerHTML=icon('path',16)+'Critical path'
  $('#modes').innerHTML=Object.entries(views).map(([s,l])=>`<button data-mode="${s}" aria-pressed="${mode===s}">${icon(s,16)}${l}</button>`).join('')
  for(const e of $$('[data-stage]')) e.setAttribute('aria-current',String(Number(e.dataset.stage)===group))
  for(const e of $$('[data-status]')) e.setAttribute('aria-pressed',String(e.dataset.status===state))
  for(const e of $$('[data-kind]')) e.setAttribute('aria-pressed',String(e.dataset.kind===work))
  $('#active').hidden=!(group!==-1||work||state||query||critical||focus)
  $('#all-tickets').setAttribute('aria-pressed',String($('#active').hidden))
  const terms=[group!==-1 && model.groups[group].name, work && kinds[work],
    state==='recheck'?'Recheck after upstream work':filters[state as keyof typeof filters],
    critical && 'Longest path',focus && 'Chain for #'+focus].filter(Boolean)
  $('#active').innerHTML=`<span>${visible.length} of ${model.data.length}${terms.length?' / '+esc(terms.join(' / ')):''}</span>
    <button data-reset>${icon('close',14)}Clear filters</button>`
  $('#announce').textContent=visible.length+' tickets in '+views[mode]
  hideTip()
  renderView(reset)
  saveRoute()
}

function saveRoute(){
  const params=new URLSearchParams()
  for (const [key,value] of Object.entries({stage:group+1,kind:work,status:state,q:query,path:critical?1:0,chain:focus,ticket:picked}))
    if(value)params.set(key,String(value))
  const next='#'+mode+(params.size?'?'+params:'')
  if(location.hash!==next)history.replaceState(null,'',next)
  if(window.parent!==window)window.parent.postMessage({type:'aiur-build-view',hash:next},location.origin)
}
function resetFilters(){
  group=-1; work=''; state=''; query=''; focus=0; critical=false; step=0
}
function showRoute(){
  const [kind,args]=location.hash.slice(1).split('?'), p=new URLSearchParams(args)
  resetFilters()
  mode=Object.hasOwn(views,kind)?kind:'build'
  group=model.groups[Number(p.get('stage'))-1]?.group??-1
  const selected=p.get('kind')
  if(isKind(selected))work=selected
  const statusParam=p.get('status')||''
  if(Object.hasOwn(filters,statusParam))state=statusParam
  query=(p.get('q')||'').slice(0,120)
  critical=p.get('path')==='1'
  focus=model.by.has(Number(p.get('chain')))?Number(p.get('chain')):0
  picked=model.by.has(Number(p.get('ticket')))?Number(p.get('ticket')):0
  render()
  if(picked)openTicket(picked)
  else if(dialog.open)dialog.close()
}


function openTicket(n:number){
  const t=model.by.get(n)
  if(!t)return
  if(!dialog.open)copyFrom=document.activeElement instanceof HTMLElement ? document.activeElement : null
  picked=n
  const prs=[...t.prs,...t.landed]
  const expl:Record<Ticket["state"],string>={
    done:t.unfinished.length ? 'Marked complete on GitHub. Recheck the handoff when the remaining work lands.' :
      'GitHub closed this ticket as completed.', closed:'Closed without a completion record.',
    available:'Open to contributions. Listed prerequisites are complete. Check the issue for scope and availability.',
    draft:'A draft PR references this ticket. Review and completion are still outstanding.',
    review:'A PR references this ticket. The issue remains open.',
    landed:'A PR merged. The issue is still open. Check the remaining acceptance criteria.',
    paused:'Work is paused. Check the issue before resuming.',
    feedback:'The ticket is awaiting review.',
    rework:'The current change needs another pass.',
    merging:'The change is waiting to land.',
    working:'GitHub marks work in progress.', blocked:t.alsoPaused?'Both holds must clear before work resumes.':'See the issue for the latest blocker.',
    deferred:'Work on this interface is deferred until the owner reopens it.',
    planned:'In the plan, awaiting activation.', waiting:'Waiting on the prerequisites below.',
    unknown:'No current ticket observation.'
  }
  const reference=sourceURL()+'/components/'+t.owner+'.md#'+t.id.toLowerCase()
  $('#inside').innerHTML=`<div class="drawer-controls"><span>#${t.n} / ${esc(t.name)}</span><button class="tool" data-copy title="Copy ticket link" aria-label="Copy ticket link">${icon('copy')}</button><button class="tool" data-close aria-label="Close ticket">${icon('close')}</button></div>
    <div class="drawer-content"><h2 id="detail-title">${esc(t.title)}</h2>${status(t)}
    <p>${expl[t.state]}</p>
    <div class="links">${target(repo+'/issues/'+t.n,'GitHub issue')}${target(reference,'Specification')}
      <button class="chip" data-chain="${t.n}">${icon('dag',16)}Trace chain</button></div>
    ${prs.length ? `<section><h3>Pull requests</h3><div class="pr-links">${prs.map(p=>target(repo+'/pull/'+p.number,
      icon(p.merged?'merged':p.draft?'draft':'review',15)+'#'+p.number+' / '+(p.merged?'Merged':p.draft?'Draft':'Open'))).join('')}</div></section>` : ''}
    ${ticketRelations(t,model.by)}
    <section><h3>Milestone</h3><button class="stage-select" data-stage="${t.group}">${esc(plan.stages[t.group].name)}</button>
    <dl>${[['Work type',kinds[t.kind]],['Build rank',t.rank+' / '+model.data.length],['Wave',t.wave],['Priority','P'+t.priority],['Complexity',t.points+' pt'],['Area',t.feature],['Lane',t.area]].map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>
    <section><h3>Implementation</h3><code>${esc(t.operation)}</code><code>${esc(t.path)}</code></section>
    <footer>Ticket updated ${format(t.time)} / ${esc(t.id)}</footer></div>`
  if(!dialog.open)dialog.showModal()
  $('#inside').scrollTop=0
  $('[data-close]').focus({preventScroll:true})
  hideTip()
  pathLight(model.by,n)
  saveRoute()
}
function close(){
  if(dialog.open)dialog.close()
  picked=0
  pathLight(model.by,0)
  saveRoute()
  if(copyFrom?.isConnected)copyFrom.focus({preventScroll:true})
}

function zoom(value:string){
  const viewport=$('.bo-scroll'), mapEl=$('.map')
  if(!viewport||!mapEl)return
  const x=(viewport.scrollLeft+viewport.clientWidth/2)/mapEl.offsetWidth
  const sizes=[0,18,40,90,160,280]
  step=value==='-'||value==='+'?sizes[Math.max(0,Math.min(sizes.length-1,sizes.indexOf(step)+(value==='-'?-1:1)))]:+value
  renderView(false)
  const after=$('.bo-scroll')
  after.scrollLeft=x*$('.map').offsetWidth-after.clientWidth/2
}

function showGroup(index:number){
  if(dialog.open)close()
  resetFilters()
  group=index
  render()
}
function hideTip(){ $('#tip').hidden=true }
function showTip(el:HTMLElement,event:PointerEvent | FocusEvent){
  const t=model.by.get(Number(el.dataset.tip))!
  const tooltip=$('#tip')
  tooltip.innerHTML=`<span class="meta">#${t.n} / ${esc(t.name)}</span><strong>${esc(t.title)}</strong>${status(t)}`
  tooltip.hidden=false
  const box=el.getBoundingClientRect(),x='clientX' in event?event.clientX:box.left,y='clientY' in event?event.clientY:box.top
  tooltip.style.left=Math.max(6,Math.min(innerWidth-tooltip.offsetWidth-8,x+15))+'px'
  tooltip.style.top=(y+tooltip.offsetHeight+22>innerHeight?y-tooltip.offsetHeight-15:y+15)+'px'
}

document.addEventListener('click',e=>{
  const el=e.target instanceof Element && e.target.closest('button')
  if(!el||!model)return
  const d=el.dataset
  if(d.pick)openTicket(+d.pick)
  else if(d.close!=null)close()
  else if(d.copy!=null){
    navigator.clipboard?.writeText(location.href).then(()=>{el.innerHTML=icon('done');el.ariaLabel='Copied'},
      ()=>{el.ariaLabel='Copy unavailable';el.textContent='Select the URL'})
  }
  else if(d.chain){
    close();resetFilters();focus=+d.chain;mode='dag';step=160;render()
    const center=scope.querySelector<HTMLElement>('[data-id="'+focus+'"]')
    const pan=$('.bo-scroll')
    if(center&&pan){
      pan.scrollLeft=center.offsetLeft-pan.clientWidth/2+$('.axis').offsetWidth/2
      pan.scrollTop=center.offsetTop-pan.clientHeight/2
    }
    pathLight(model.by,focus)
  }
  else if(d.stage!=null)showGroup(+d.stage)
  else if(d.mode){mode=d.mode;render()}
  else if(isKind(d.kind)){work=work===d.kind?'':d.kind;render()}
  else if(d.status){state=state===d.status?'':d.status;render()}
  else if(d.reset!=null){resetFilters();render()}
  else if(d.zoom)zoom(d.zoom)
})
dialog.addEventListener('cancel',e=>{e.preventDefault();close()})
dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)close()})
$<HTMLInputElement>('#query').oninput=e=>{ query=(e.target as HTMLInputElement).value.slice(0,120);render() }
$<HTMLSelectElement>('#stage').onchange=e=>showGroup(Number((e.target as HTMLSelectElement).value))
$<HTMLSelectElement>('#status').onchange=e=>{state=(e.target as HTMLSelectElement).value;render()}
$('#critical').onclick=()=>{const next=!critical;resetFilters();critical=next;render()}
document.addEventListener('keydown',e=>{
  if(!model||dialog.open||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='/'&&e.target!==$<HTMLInputElement>('#query')){e.preventDefault();$<HTMLInputElement>('#query').focus()}
  if(e.key==='Escape'){resetFilters();render()}
})
let last=0
function light(e:PointerEvent | FocusEvent){
  if(!model||dialog.open)return
  const el=e.target instanceof Element ? e.target.closest<HTMLElement>('[data-id]') : null
  const id=el?Number(el.dataset.id):0
  if(last===id)return
  last=id
  pathLight(model.by,id||focus)
  if(el?.dataset.tip)showTip(el,e)
  else hideTip()
}
function settle(){
  if(!model)return
  last=0;hideTip()
  pathLight(model.by,picked||focus)
}
scope.addEventListener('pointerover',light)
scope.addEventListener('focusin',light)
scope.addEventListener('pointerleave',settle)
scope.addEventListener('focusout',settle)
scope.addEventListener('scroll',hideTip,true)
new ResizeObserver(()=>{
  if(!model||!visible?.length)return
  cancelAnimationFrame(frame)
  frame=requestAnimationFrame(()=>{ if(mode==='build')drawCards();if(mode==='dag')renderView(false) })
}).observe(scope)

async function update(passive=false){
  if(reading||!plan)return
  attempted=Date.now()
  reading=true
  $<HTMLButtonElement>('#refresh').disabled=true
  $('#stamp').textContent='Checking GitHub…'
  try{
    const next=await refresh(plan,snapshot)
    const nextModel=project(plan,next)
    const changed=JSON.stringify([snapshot.issues,snapshot.prs])!==JSON.stringify([next.issues,next.prs])
    snapshot=next;model=nextModel;synced=true
    storage.write(cacheKey, JSON.stringify({sha:plan.sha,saved:next}))
    $('#warn').hidden=true
    if(changed||!passive){
      const scroll=$('#inside').scrollTop
      const selected=document.activeElement instanceof HTMLButtonElement ? document.activeElement : null
      // The ruler and milestone list have separate buttons for the same stage.
      const section=selected?.closest('#view,#kinds,#totals,#ruler,#milestones,#modes')
      const key=['id','kind','status','stage','mode'].find(name=>selected?.dataset[name]!==undefined)
      summarize()
      render(false)
      if(picked){openTicket(picked);$('#inside').scrollTop=scroll}
      else if(section&&selected&&key){
        const replacement=[...section.querySelectorAll('button')].find(b=>b.dataset[key]===selected.dataset[key])
        replacement?.focus({preventScroll:true})
      }
    }
  }catch(error){
    $('#warn').textContent=(error instanceof Error && error.message==='limit'?'GitHub rate limit':'Refresh failed')+
      ' · last complete snapshot'
    $('#warn').hidden=false
  }finally{
    reading=false;$<HTMLButtonElement>('#refresh').disabled=false;timeTag()
  }
}
async function start(){
  const response=await fetch('snapshot.json')
  const bundled=await response.json()
  plan=bundled.plan;snapshot=resume(plan,bundled.saved,storage.read(cacheKey))
  model=project(plan,snapshot)
  summarize()
  showRoute()
  window.addEventListener('hashchange',showRoute)
  $<HTMLButtonElement>('#refresh').onclick=()=>update()
  // Visible dashboards only. Share the same cooldown for tab focus and the
  // freshness check to avoid repeated reads while switching windows.
  const check=()=>{
    if(!document.hidden&&Date.now()-Math.max(attempted,Date.parse(snapshot.checked))>=300000)update(true)
  }
  update(true)
  document.addEventListener('visibilitychange',check)
  window.addEventListener('focus',check)
  setInterval(check,60000)
}
start().catch(e=>{
  scope.innerHTML=`<p class="empty">The build snapshot could not be opened. ${target(repo+'/tree/v1','View V1 on GitHub')}</p>`
  console.error(e)
})
