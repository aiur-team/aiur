import assert from 'node:assert/strict';
import {armPose,at,branch,bus,chamber,distance,job,loop,offset,order,orders,period,pitch,
  playback,quarter,rail,routes,slots,spurs,stations,starts,switchState,variant} from '../src/home/yard-motion.js';
import {eastDock} from '../src/home/railway.js';
import {heights,inputs,paint,projects} from '../src/home/projects.js';
import {modelColors,modelMark} from '../src/home/model-marks.js';
import {appArt,models} from '../src/home/app-art.js';
import {craneArt,productArt,yardDefs} from '../src/home/yard-art.js';

function aligned(p,[x,y,z=0],label,tolerance=1e-7){
  const error=Math.hypot(p.x-x,p.y-y,p.z-z);
  assert(error<tolerance,`${label} missed by ${error}`);
}

// Every car must clear the crop before any axle reappears at the other end.
for(const reset of [-quarter,3*quarter]){
  for(let delta=-143;delta<=44;delta+=.5) for(const axle of [143,44,-44]){
    const [x,y]=rail(reset+delta+axle),[u,v]=at(x,y);
    assert(u< -128-80 || u>eastDock+158+80 || v< -128-80 || v>852+80,
      `Train visible at reset ${reset}, axle ${axle}, offset ${delta}`);
  }
}

assert(playback>=2);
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
for(const device of [...routes.flat(),...stations.flat(2),...spurs]){
  const moves=device.moves;
  assert(moves.length,'unused device');
  for(const [i,s] of moves.entries()){
    const next=moves[(i+1)%moves.length].epoch+(i+1===moves.length?loop:0);
    assert(s.epoch+s.end-s.start<next,'overlapping assignments');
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
    const spur=s.type==='switch'?spurs[0]:s.type==='connector'?spurs[1]:null;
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
      assert(mid.busy===1&&Math.abs(mid.progress-.5)<1e-6);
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
      assert(!p.rail&&p.claw===undefined&&p.z===0&&p.x>=x,label+' conveyor');
      if(spur){
        assert.equal(switchState(clock(t),spur),1);
        if(s.type==='switch'){
          assert(l===1&&p.y>=y);
          assert.equal(armPose(routes[l][1],clock(t)).closed,0);
        }else{
          assert(l===0&&p.y<=branch[0]);
          assert.equal(armPose(routes[l][2],clock(t)).closed,0);
          assert.equal(armPose(routes[l][3],clock(t)).closed,0);
        }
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
        if(l===1&&!run.switched&&Math.abs(p.x-spurs[0].fn(0)[0])<7)
          assert.equal(switchState(clock(t),spurs[0]),0,label+' unintended diversion');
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
console.log('Verified 20 four-step builds, 3 inbound request types per lane, 10 finished models per lane, 5 model marks on independent crane pivots, 12 stations, both switches and all handoffs.');
