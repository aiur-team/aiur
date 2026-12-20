import assert from 'node:assert/strict';
import {armPose,at,branch,bus,chamber,decks,distance,freightLayer,job,journey,loop,offset,order,orders,period,pitch,
  playback,quarter,rail,routes,slots,diverters,stations,starts,switchState,variant,beltPoint,beltSpeed,slatPitch} from '../src/home/yard-motion.js';
import {eastDock,trackEdge,center} from '../src/home/railway.js';
import {heights,inputs,paint,projects} from '../src/home/projects.js';
import {modelColors,modelMark} from '../src/home/model-marks.js';
import {appArt,models} from '../src/home/app-art.js';
import {craneArt,floorArt,plant,productArt,trainArt,treadMarks,yardDefs} from '../src/home/yard-art.js';

function aligned(p,[x,y,z=0],label,tolerance=1e-7){
  const error=Math.hypot(p.x-x,p.y-y,p.z-z);
  assert(error<tolerance,`${label} missed by ${error}`);
}

// The top bends are mirrored quarter turns. The tails travel east along the floor.
for (let s=-quarter+1;s<=180;s+=1) {
  const [x,y,a]=rail(s), [u,v,b]=rail(2*quarter-s);
  assert(Math.hypot(x+u-2*center,y-v,a+b)<1e-7);
  if(s< -310)assert(Math.abs(a)<1e-8 && x<0 && u>eastDock);
  if(s>= -140)assert.deepEqual([x,a,u,b],[30,90,eastDock,-90]);
  const [nx,ny]=rail(s+.01);
  assert(Math.abs(Math.hypot(nx-x,ny-y)-.01)<1e-7);
  assert(Math.abs(Math.atan2(ny-y,nx-x)*180/Math.PI-a)<.01);
}

// Every car must clear the crop before any axle reappears at the other end.
for(const reset of [-quarter,3*quarter]){
  for(let delta=-143;delta<=44;delta+=.5) for(const axle of [143,44,-44]){
    const [x]=rail(reset+delta+axle);
    assert(x<trackEdge-80 || x>2*center-trackEdge+80,
      `Train visible at reset ${reset}, axle ${axle}, offset ${delta}`);
  }
}

assert(playback>1 && playback<2);
assert.equal(slots,10);
assert.equal(loop,slots*period);
assert.equal(new Set(paint).size,slots);
// Providers decorate the crane bases. Routing and physical timing stay provider-independent.
const marks=['claude','codex','gemini','deepseek','kimi'].map(key=>{
  const path=modelMark(key).match(/<path d="([^"]+)"/)?.[1];
  assert(path&&modelColors[key],`missing story artwork for ${key}`);
  return path;
});
assert.equal(new Set(marks).size,marks.length,'each story model needs a distinct glyph');
const shown=new Set();
for(const arm of routes.flat()){
  const art=craneArt(arm);
  const key=art.match(/data-provider="([^"]+)"/)?.[1];
  assert(modelColors[key]&&art.includes(modelMark(key,34)), 'missing model on pivot cap');
  shown.add(key);
  assert(!('model' in arm)&&marks.filter(path=>art.includes(path)).length===1);
  assert(art.includes('data-grip-light'));
}

assert.equal(shown.size,marks.length);
assert(craneArt(routes[1][0]).includes('data-provider="claude"'));
assert.equal(decks[0].height,decks[1].height);
assert.equal(decks[0].width,decks[1].width);
for(const [l,deck] of decks.entries()){
  const [a,b,c]=routes[l].slice(1,-1).map(crane=>crane.base[0]);
  assert.equal(b-a,c-b,'share the deck evenly between the three cranes');
  assert.equal(b,deck.x+deck.width/2,'center the shared cranes');
  const inset=([x,y],rx,ry)=>Math.min(x-deck.x-rx,deck.x+deck.width-x-rx,
    y-deck.y-ry,deck.y+deck.height-y-ry);
  for(const {base} of routes[l])assert(inset(base,34,34)>=7,'crane foot exceeds its platform');
  assert(inset(deck.projector,38,32)>=16,'gateway must be inset from the platform edge');
  const [x,y]=deck.projector;
  for(let s=-quarter;s<3*quarter;s+=2){
    const [u,v]=rail(s);
    assert(Math.hypot(Math.max(Math.abs(x-u)-38,0),Math.max(Math.abs(y-v)-32,0))>75,
      'allow at least 40 units between the gate projector and track edge');
  }
}
assert.equal(trainArt().match(/data-axle=/g)?.length,12,'three axles per train');
const built=models(),defs=yardDefs();
assert.deepEqual(inputs,['Text message','Voice note','Image attachment']);
assert.equal(orders.length,slots);
assert.equal(bus.length,2);
for(const l of bus.keys()){
  const lane=orders.map(pair=>pair[l]);
  assert.deepEqual(new Set(lane.map(r=>r.mode)),new Set(inputs.keys()),'all request icons must reach each lane');
  assert.deepEqual(new Set(lane.map(r=>r.id)),new Set(projects.keys()),'all projects must use each lane');
}
for(const pair of orders){
  assert.equal(pair.length,bus.length);
  assert.notEqual(pair[0].mode,pair[1].mode,'each incoming train needs two different request icons');
  assert.notEqual(pair[0].id,pair[1].id,'each departing train needs two different finished projects');
}
assert.equal(new Set(projects.map(p=>appArt(p.id))).size,slots);
assert.equal(new Set(projects.map(p=>p.pairs.join(''))).size,slots);
for(const {id,parts,pairs} of projects){
  assert.equal(parts.length,4);
  assert.equal(pairs.length,starts.length);
  assert(pairs.every(mask=>[1,2,3].includes(mask)));
  for(let n=1;n<=4;n++){
    const art=appArt(id,n),prev=appArt(id,n-1);
    assert(art.startsWith(prev)&&art.length>prev.length&&!/NaN|undefined/.test(art));
    assert(heights[id][n-1]>0&&built.includes(`id="model-${id}-${n}"`));
  }
}

// The timetable wraps at ten pairs of requests, independently of the four trains.
assert.equal(routes.flat().length,10);
// The two bus lanes run behind the near crane row, including the Gemini
// unloader. A product on the near branch can legitimately cover that row.
assert.deepEqual([...branch,...bus].map(freightLayer),[0,2,1,1]);
// The elbow solver needs clearance from the pivot, including when the arm
// is empty and swings back into position for a different ticket.
for(const a of routes.flat())for(let frame=0;frame<loop*60;frame++){
  const pose=armPose(a,frame/60),r=Math.hypot(pose.x-a.base[0],pose.y-a.base[1]);
  assert(r>25,'wrist crosses the elbow singularity');
  const link=a.outbound?101:a.i===0?88:91;
  assert(Math.hypot(r,pose.z+pose.top+18)<2*link,'arm cannot reach its load');
  const [x,y]=at(pose.x,pose.y,pose.z+pose.top+24);
  for(const deck of decks){
    const [u,v]=at(...deck.projector,73);
    const gap=Math.hypot(Math.max(0,Math.abs(x-u)-41),Math.max(0,Math.abs(y-v)-41));
    assert(gap>45,'claw crosses the gateway projection');
  }
}
assert.equal(diverters.length,2);
const floor=floorArt();
assert.equal(floor.match(/data-switch=/g)?.length,2);
assert.equal(floor.match(/data-spur/g)?.length,2);
// Only near-row machines occlude the hands. The gaps between them stay open.
const {far,near}=plant();
for(const [lane,row] of [far,near].entries()){
  assert.equal(row.match(/data-chamber=/g)?.length,6);
  for(const {i,k} of stations[lane].flat())assert(row.includes(`data-chamber="${lane} ${i} ${k}"`));
}
for(const {l,track,start,end,lip} of diverters){
  assert(floor.includes(track)&&track.endsWith('V'+lip[1]),'straight return outlet');
  assert.equal(Math.abs(lip[1]-bus[l]),21,'roller must just overlap the main tread');
  assert.deepEqual(beltPoint(l,end).slice(0,2),lip);
  for(let d=start;d<end;d+=.5){
    const [x,y,u,v]=beltPoint(l,d),[a,b]=beltPoint(l,d+.001);
    assert(Math.abs(Math.hypot(u,v)-1)<1e-8);
    assert(Math.hypot(a-x-.001*u,b-y-.001*v)<1e-7,'broken tangent in service belt');
  }
  const marks=treadMarks(l,0);
  assert.notDeepEqual(marks,treadMarks(l,1));
  assert.deepEqual(marks,treadMarks(l,slatPitch*3));
  assert.equal(marks.seams,treadMarks(l,slatPitch).seams);
}
for(const device of [...routes.flat(),...stations.flat(2),...diverters]){
  const moves=device.moves;
  assert(moves.length,'unused device');
  for(const [i,s] of moves.entries()){
    const next=moves[(i+1)%moves.length].epoch+(i+1===moves.length?loop:0);
    assert(s.epoch+s.end-s.start<next,'overlapping assignments');
    if(s.type==='arm')assert(next-s.epoch-(s.end-s.start)>1.4,'no time to reposition');
  }
}

const covered=new Set();
for(const run of orders.flat()){
  const {j,l,id,mode,steps,segments,release}=run;
  const label=`lane ${l} slot ${j}`,load=t=>job(t,run),clock=t=>j*period+t;
  const first=segments[0],last=segments.at(-1);
  assert(defs.includes(`id="yd-cargo-${mode}"`),label+' missing input icon');
  assert(productArt(j,l).includes(`href="#yd-cargo-${mode}"`),label+' must render a request on arrival');
  assert.equal(id,variant(j,l));
  assert.equal(release,period*4);
  assert.equal(order(j-slots,l),run);
  assert.equal(order(j+slots,l),run);
  assert.equal(first.device,0);
  assert.equal(last.device,routes[l].length-1);
  const expected=projects[id].pairs.flatMap((mask,i)=>
    [0,1].filter(k=>mask&(1<<k)).map(k=>[i,k]));
  assert.deepEqual(steps.map(s=>[s.i,s.k]),expected);
  assert.deepEqual(steps,segments.filter(s=>s.type==='machine'));
  assert.equal(steps.length,4);

  // A crane cannot pick up cargo again just because a pair of stations ended.
  // Changes of belt must exactly match transitions into and out of selected runs.
  const bits=projects[id].pairs.flatMap(mask=>[!!(mask&1),!!(mask&2)]);
  const transfers=segments.slice(1,-1).filter(s=>s.type==='arm'||s.type==='switch');
  const changes=bits.flatMap((value,k)=>value!==!!bits[k-1]?[starts[0]+pitch*k]:[]);
  assert.deepEqual(transfers.map(s=>s.to[0]),changes,label+' unnecessary transfer');
  assert.equal(segments.filter(s=>s.type==='switch').length,+bits[0]);
  assert.equal(segments.filter(s=>s.type==='return').length,+bits.at(-1));
  assert.equal(transfers[0].type,bits[0]?'switch':'arm');
  if(!bits[0])assert.equal(transfers[0].to[0],starts[0]+pitch);
  assert.deepEqual(segments.at(-2).to,[1334,bus[l]]);
  for(const s of transfers)assert.notEqual(s.from[1],s.to[1]);
  for(const s of steps)assert(s.hold>0);
  for(const s of segments.filter(s=>s.type==='belt'))assert(s.to[0]>s.from[0]);
  // Inbound wagons carry requests. Only outbound wagons carry completed models.
  for(const incoming of [true,false]){
    const axle=(l?44:-44)*(incoming?1:-1);
    for(let frame=0;frame<=120;frame++){
      const t=incoming?-period*frame/120:last.end+period*frame/120;
      const trainClock=t+offset(l)-(incoming?0:2*period);
      const p=load(t);
      assert(p.rail&&p.stage===(incoming?0:4),label+' wrong wagon payload');
      aligned(p,rail(distance(trainClock)+axle).slice(0,2),`${label} wagon at ${t}`);
    }
  }
  const contacts=[[.24,first.from]];
  let stage=0;
  for(const s of segments){
    assert(s.end>s.start&&s.id===id&&s.stage===stage);
    const arm=s.type==='arm'?routes[l][s.device]:null;
    const station=s.type==='machine'?stations[l][s.i][s.k]:null;
    const spur=s.type==='switch'?diverters[l]:null;
    if(arm)assert(arm.moves.includes(s));
    if(spur){
      assert(spur.moves.includes(s));
      for(const t of [s.start-.6,s.end+.6])assert.equal(switchState(clock(t),spur),0);
    }
    if(station){
      assert(s.mid<s.inspect&&s.inspect<s.end,label+' step must stop before the next caption');
      assert(load(s.mid).inside&&!load(s.inspect).inside,label+' chamber visibility');
      assert.equal(load(s.inspect).stage,stage+1);
      aligned(load(s.inspect),s.to,label+' inspect at exit',3);
      covered.add(station);
      assert(station.moves.includes(s));
      assert.equal(station.x,starts[s.i]+pitch*(s.k+.5));
      aligned(load(s.mid),[station.x,branch[l]],label+' build');
      assert.deepEqual([load(s.mid-.001).stage,load(s.mid+.001).stage],[stage,stage+1]);
      const mid=chamber(clock(s.mid),station);
      assert(mid.busy===1&&mid.fillOpacity===1&&Math.abs(mid.progress-.5)<1e-6);
      const bar=t=>chamber(clock(t),station);
      assert.equal(bar(s.start+.1).progress,0,label+' inherited another job’s progress');
      assert.equal(bar(s.end-.01).progress,1,label+' missing completed bar');
      let opacity=1;
      for(let frame=1;frame<60;frame++){
        const state=bar(s.end+frame/50);
        assert.equal(state.progress,1,label+' bar drained during fade');
        assert(state.fillOpacity>0&&state.fillOpacity<opacity&&opacity-state.fillOpacity<.03);
        opacity=state.fillOpacity;
      }
      for(const t of [s.end+1.21,s.start-.36]){
        assert.equal(bar(t).fillOpacity,0,label+' bar still visible between jobs');
        assert.equal(bar(t).progress,0,label+' idle bar still full');
      }
      for(const t of [s.start-.36,s.mid,s.end+.36]){
        const doors=chamber(clock(t),station);
        assert(doors.input===0&&doors.output===0,label+' doors failed to close');
      }
    }
    contacts.push([s.start,s.from],[s.end,s.to]);
    const crossed=new Set();
    let x=s.from[0],y=s.from[1];
    for(let f=0;f<240;f++){
      const t=s.start+(s.end-s.start)*f/240,p=load(t);
      assert.equal(p.stage,station&&t>=s.mid?stage+1:stage,label+' unexpected transformation');
      const depth=freightLayer(p.y);
      for(const crane of routes.flat()){
        assert.equal(depth>crane.l,p.y>crane.base[1],label+' incorrect depth at crane '+crane.i);
      }
      if(arm?.outbound)assert.equal(depth,1,label+' outbound cargo must stay between the arms');
      if(arm){
        const pose=armPose(arm,clock(t));
        aligned(pose,[p.x,p.y,p.z],`${label} claw ${s.device} at ${t}`);
        if(!p.rail)assert.equal(p.claw,s.device);
        if(p.z>0)assert(pose.closed>.999&&pose.top===s.top);
        // A long reach must pass around a skipped building, including the pallet.
        if(Math.abs(p.y-branch[l])<49+23)for(const machine of stations[l].flat()){
          assert(Math.abs(p.x-machine.x)>=32+23,label+' claw crossed a building');
        }
        if(f===120)assert(p.z>38,label+' claw failed to lift');
        continue;
      }
      assert(!p.rail&&p.claw===undefined&&p.z>=0&&p.z<=(s.type==='return'?5:0)&&p.x>=x,label+' conveyor');
      if(f&&!station){
        const speed=Math.hypot(p.x-x,p.y-y)*240/(s.end-s.start);
        assert(Math.abs(speed-beltSpeed)<.01,label+' inconsistent belt speed');
      }
      if(spur){
        assert.equal(switchState(clock(t),spur),1);
        assert(l?p.y>=y:p.y<=y);
        assert.equal(p.x<=starts[0],true);
      }else if(s.type==='return'){
        assert.equal(s.from[0],starts[0]+6*pitch);
        assert.equal(s.from[1],branch[l]);
        assert.equal(s.to[1],bus[l]);
        const [lipX,lipY]=diverters[l].lip;
        if(Math.abs(p.y-bus[l])<=Math.abs(lipY-bus[l])){
          assert.equal(p.x,lipX,label+' return bent across main belt');
        }
        assert(l?p.y<=y:p.y>=y);
      }else if(station){
        assert.equal(p.y,branch[l]);
        const doors=chamber(clock(t),station);
        // A 46-unit pallet crossing an 8-unit gate needs 27 units of clearance.
        for(const [gate,dx] of [['input',-36],['output',36]]){
          if(Math.abs(p.x-station.x-dx)>=27)continue;
          crossed.add(gate);
          assert(doors[gate]>.82,`${label} blocked ${s.i}/${s.k} ${gate} at ${t}`);
        }
      }else{
        assert(s.type==='belt'&&p.y===bus[l]);
        if(!run.switched&&Math.abs(p.x-diverters[l].x)<7)
          assert.equal(switchState(clock(t),diverters[l]),0,label+' unintended diversion');
      }
      x=p.x;y=p.y;
    }
    if(station){
      assert.equal(crossed.size,2,label+' missed gate');
      stage++;
    }
  }
  assert.equal(stage,4);
  for(const [t,point] of contacts)for(const dt of [-1e-6,0,1e-6]){
    aligned(load(t+dt),point,`${label} handoff at ${t+dt}`,.001);
  }
}
assert.equal(covered.size,12);

// A guided ticket borrows the regular machines without adding work to the
// live loop. Seek in both directions to exercise the two entry paths.
const devices=[...routes.flat(),...stations.flat(2),...diverters];
const idleMoves=devices.map(d=>d.moves.slice());
for(const stops of [[0,1,2,3,4,5],[2,3,4]]){
  const {run,device,clock}=journey(stops),load=position=>job(clock(position),run);
  const full=stops[0]===0;
  assert.equal(run.l,0);
  assert.equal(run.switched,full);
  assert.deepEqual(run.steps.map(s=>2*s.i+s.k),stops);
  assert.deepEqual(run.segments.filter(s=>s.type==='arm').map(s=>s.device),full?[0,4]:[0,1,3,4]);
  assert.equal(run.segments.some(s=>s.type==='return'),full);
  const [lipX,lipY]=diverters[0].lip;
  if(full){
    const exit=run.segments.find(s=>s.type==='return');
    const dropStart=exit.end-(bus[0]-lipY)/beltSpeed;
    aligned(job(dropStart,run),[lipX,lipY,5],'guided ticket at roller');
    aligned(job(exit.end,run),[lipX,bus[0],0],'guided landing');
  }else{
    const belt=run.segments.at(-3);
    aligned(job(belt.start+(lipX-belt.from[0])/beltSpeed,run),[lipX,bus[0],0],'guided bypass');
  }
  assert(run.segments.every(s=>s.top===5),'ticket must retain its physical height');
  assert(load(-1).rail&&load(stops.length).rail);
  aligned(load(-1),[30,bus[0]],'guided arrival');
  aligned(load(stops.length),[eastDock,bus[0]],'guided departure');
  for(const [index,n] of stops.entries()){
    const station=stations[0].flat()[n],panel=chamber(clock(index),device(station));
    aligned(load(index),[station.x,branch[0]],'guided station '+n);
    assert(load(index).inside&&panel.busy===1&&Math.abs(panel.progress-.5)<1e-7);
    const [x,y]=at(station.x,branch[0]+13,34);
    for(const arm of routes[0].slice(1,-1)){
      const parked=armPose(device(arm),clock(index));
      const [u,v]=at(parked.x,parked.y,parked.z+parked.top+25);
      assert(Math.abs(x-u)>66||v<y-49,'parked hand covers a guided icon');
    }
  }
  for(const [n,station] of stations.flat(2).entries()){
    assert.equal(device(station).moves.length,+stops.includes(n),'unexpected guided station');
  }
  for(let frame=stops.length*180;frame>=-180;frame--){
    const position=frame/180,t=clock(position),p=load(position);
    assert(Number.isFinite(p.x+p.y+p.z));
    for(const arm of routes[0].slice(1,-1)){
      const hand=armPose(device(arm),t),r=Math.hypot(hand.x-arm.base[0],hand.y-arm.base[1]);
      assert(r>25&&Math.hypot(r,hand.z+hand.top+18)<182,'guided arm outside reach');
    }
    if(p.claw!==undefined){
      const hand=armPose(device(routes[0][p.claw]),t);
      aligned(hand,[p.x,p.y,p.z],'guided grip at '+position);
    }
    if(!full)assert.equal(switchState(t,device(diverters[0])),0);
    if(p.inside)assert(stops.some(n=>Math.abs(p.x-stations[0].flat()[n].x)<61));
  }
}
assert.deepEqual(devices.map(d=>d.moves),idleMoves,'guided route changed the yard schedule');

// Include the previous cycle's departing loads and the next train's incoming cargo.
for(const l of [0,1]){
  let floor=Infinity,screen=Infinity;
  for(let frame=0;frame<loop*120;frame++){
    const time=frame/120,active=[];
    for(let j=-5;j<=slots;j++){
      const age=time-period*j,run=order(j,l);
      if(age< -period||age>=run.release+period)continue;
      const p=job(age-offset(l),run),[u,v]=at(p.x,p.y,p.z);
      for(const q of active){
        floor=Math.min(floor,Math.hypot(p.x-q.x,p.y-q.y));
        screen=Math.min(screen,Math.hypot(u-q.u,v-q.v));
      }
      active.push({...p,u,v,age});
    }
    if(frame%(period*120)===120){
      const outbound=active.filter(p=>p.rail&&p.age>0&&p.stage===4);
      assert.equal(outbound.length,1,`lane ${l} departure at ${time}`);
      aligned(outbound[0],[eastDock,bus[l]],`lane ${l} departure at ${time}`);
    }
  }
  const report=`Lane ${l} minimum spacing: ${floor.toFixed(1)} on floor, ${screen.toFixed(1)} projected.`;
  assert(floor>=65&&screen>=60,report);
  console.log(report);
}
console.log('Verified 20 four-step builds, two guided journeys, 3 inbound request types per lane, 10 finished models per lane, 5 model marks on 10 crane pivots, 12 stations, two switches, two return belts and all handoffs.');
