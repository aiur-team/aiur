// Read-only counterexamples for LANDING.md. Plain data only. No runtime,
// repository or credentials. A returned proposal grants no authority.
type Budget = {
  landingsPerDay:number, poolMinutesPerHour:number, allocatedMinutesPerHour:number,
  costPerLanding:number, horizonHours:number
}

// Caller apportions each pool once across its targets. Count occupied
// runner-minutes (including cancelled work), never elapsed workflow time.
export function places(b: Budget): number | null {
  const {landingsPerDay:day,poolMinutesPerHour:pool,allocatedMinutesPerHour:part,
    costPerLanding:cost,horizonHours:hours} = b
  if (![day,pool,part,cost,hours].every(Number.isFinite) ||
      day<0 || part<0 || part>pool || cost<=0 || hours<=0) return null
  const w=Math.floor(hours*Math.min(day/24, part/cost))
  return Number.isSafeInteger(w) ? w : null
}

export function count(open: string[], reserved: string[]) {
  // Both lists already resolved to publication keys within the same target.
  return new Set([...open,...reserved]).size
}

type Mode = 'normal' | 'finish' | 'stop'
type Sample = {
  at:number, used:number, conflicts:number, oldestReady:number,
  arrivals:number, landed:number, baseRed:boolean, complete:boolean, progress:boolean, diagnosisUntil?:number
}
type State = {at:number, mode:Mode, gap:boolean, behind:boolean, calm:boolean,
  severe?:{at:number, used:number, conflicts:number}}
const trial = {sample:15, horizon:360, high:.45, low:.20, active:2.65,
  critical:1.05, minimumStall:120, intervals:6}

// One target, time in minutes. A duplicated reading never advances recovery.
// Incomplete history breaks the proof of a sustained stall or return to health.
export function step(old:State|undefined, s:Sample, w:number|null, cfg=trial):State {
  if (old && s.at<=old.at) return old
  const mode=old?.mode??'normal'
  const at=Number.isFinite(s.at) ? s.at : old?.at??0
  const counts=[s.used,s.conflicts,s.arrivals,s.landed]
  if (s.complete!==true || w===null || !Number.isSafeInteger(w) || w<=0 ||
      counts.some(n=>!Number.isSafeInteger(n)||n<0) || s.conflicts>s.used ||
      !Number.isFinite(s.oldestReady) || s.oldestReady<0 || !Number.isFinite(s.at) ||
      typeof s.baseRed!=='boolean' || typeof s.progress!=='boolean')
    return {at,mode,gap:true,behind:false,calm:false}
  const prior=old && !old.gap && at-old.at===cfg.sample ? old : undefined
  const behind=s.arrivals>s.landed && s.used>=Math.ceil(w/2)
  const breach=s.used>w || s.conflicts>Math.ceil(cfg.high*w) || s.baseRed ||
    s.oldestReady>cfg.horizon || (behind && prior?.behind===true)
  const critical=s.used>Math.ceil(cfg.active*w) || s.conflicts>Math.ceil(cfg.critical*w)
  const last=prior?.severe
  const stalledSince=last && !s.progress && s.used>=last.used && s.conflicts>=last.conflicts ? last.at : at
  const severe=critical ? {at:stalledSince,used:s.used,conflicts:s.conflicts} : undefined
  const stalled=severe && at-severe.at>=Math.max(cfg.minimumStall,Math.ceil(cfg.intervals*cfg.horizon/w))
  const calm=!breach && !behind && s.conflicts<=Math.ceil(cfg.low*w)
  let goal=mode
  if (mode==='stop') {
    if (!critical || s.progress) goal='finish'
  } else if (mode==='normal' && breach) goal='finish'
  else if (mode==='finish') {
    if (stalled && !(s.diagnosisUntil && at<s.diagnosisUntil)) goal='stop'
    else if (calm && prior?.calm) goal='normal'
  }
  return {at,mode:goal,gap:false,behind,calm,severe}
}

// Only the pressure decision. Claims, policy and host capacity still apply.
// A credit or an exception is spent by the caller only after a successful grant.
type Pace = {w:number, near:number, restricted:boolean, credits:number, urgentDue:boolean,
  independentDue:boolean}
export function pace(mode:Mode,p:Pace,ratio=1.5) {
  if (mode==='stop' || ![p.w,p.near,p.credits].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      p.w===0 || !Number.isFinite(ratio) || ratio<1) return 'wait'
  if (mode==='normal' || p.near<(p.restricted?p.w:Math.ceil(ratio*p.w))) return 'free'
  if (p.credits>0) return 'credit'
  if (p.urgentDue) return 'urgent'
  return p.independentDue ? 'independent' : 'wait'
}

type Repair = {id:string, age:number, actionable:boolean, class?:'main'|'unblock', impact?:number, size?:number}
export function next(rows:Repair[],mode:Mode,canStart=mode==='normal') {
  const priority=(r:Repair)=>r.class==='main'?0:r.class==='unblock'?1:2
  // This comparison is inside a single eligible project and worker class.
  // A hold, another writer or insufficient skill makes a row ineligible.
  const first=rows.filter(r=>r.actionable).sort((a,b)=>priority(a)-priority(b) ||
    b.age-a.age || (b.impact??0)-(a.impact??0) || (a.size??Infinity)-(b.size??Infinity) ||
    (a.id<b.id?-1:a.id>b.id?1:0))[0]
  return first?.id ?? (mode!=='stop' && canStart?'fresh':null)
}

type Attempt = {key:string,host:number,revision:number}
type Snapshot = {revision:number, mode:Mode|'unknown', open:string[], leases:Attempt[]}

// One serialized fake authority. Exercise the optional hard bound and the
// race at publication independently of the soft pressure recommendation.
export function reserve(state:Snapshot, w:Attempt, limit:number):Snapshot {
  if (!['normal','finish'].includes(state.mode) || !w.key || state.revision!==w.revision ||
      !Number.isSafeInteger(limit) || state.open.includes(w.key) ||
      state.leases.some(l=>l.key===w.key) ||
      count(state.open,state.leases.map(l=>l.key))>=limit) return state
  return {...state,leases:[...state.leases,w]}
}
export function mayPublish(s:Snapshot, w:Attempt, limit:number|null) {
  // The publication replaces its reservation. External arrivals can consume
  // the final place even though the earlier reservation was valid.
  return limit!==null && Number.isSafeInteger(limit) && count(s.open,s.leases.map(l=>l.key))<=limit &&
    (s.mode==='normal'||s.mode==='finish') && s.revision===w.revision &&
    !s.open.includes(w.key) && s.leases.some(l=>l.key===w.key && l.host===w.host && l.revision===w.revision)
}

type Recovery = Attempt & {kind:'batch'|'repair',subject:string}
type Grant = Recovery & {approved:boolean,current:boolean,capacity:boolean}

// The caller supplies a separate, current allocation for one exact incident
// or a protected batch of existing members. An intake stop cannot grant it.
export function mayRecover(s:Snapshot, w:Recovery, g:Grant|null, totalLimit:number) {
  return ['normal','finish','stop'].includes(s.mode) && g!==null && g.approved===true &&
    g.current===true && g.capacity===true && !!w.subject && w.subject===g.subject &&
    (w.kind==='repair'||w.kind==='batch') && w.kind===g.kind && !!w.key && w.key===g.key &&
    w.host===g.host && w.revision===s.revision && g.revision===s.revision &&
    !s.open.includes(w.key) && !s.leases.some(l=>l.key===w.key) &&
    Number.isSafeInteger(totalLimit) && count(s.open,s.leases.map(l=>l.key))<totalLimit
}

type Run = {state:'queued'|'running'|'green'|'red'|'cancelled'|'unknown', head:string, current:string,
  complete:boolean,eligible:boolean,conflict:boolean,fixReady:boolean,stopped?:boolean,
  restart?:{key:string,actor:string,reason:string,head:string,approved:boolean,spent:boolean}}

// "eligible" means the queue, job demand, permissions and priority all fit.
// Returning the same recovery key twice still needs one conditional effect.
export function ciAdvice(r:Run) {
  if (!r.complete || !r.eligible || r.stopped || !r.head || r.head!==r.current) return 'wait'
  if (r.state==='cancelled') {
    const a=r.restart
    return a?.approved && !a.spent && a.head===r.head && a.actor && a.reason && a.key
      ? 'recover '+a.key : 'wait'
  }
  if (r.state==='running' || r.state==='unknown') return 'wait'
  // Replacing queued work also requires a recorded supersession plan.
  if (r.state==='queued') return 'wait'
  return r.fixReady && (r.state==='red' || (r.state==='green' && r.conflict)) ? 'one push' : 'wait'
}
