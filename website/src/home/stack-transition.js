// Keep the real buttons, focus and accessible names through both layouts.
// Measure only at the two ends. On reversal, the visible frame is the new start.
const timing={duration:390,easing:'cubic-bezier(.34,.04,.29,1)',fill:'both'};
const box=el=>el.getBoundingClientRect();
const translate=(x,y)=>'translate('+x+'px,'+y+'px)';

function read(el){
 const rect=box(el);
 if(!rect.width)return null;
 const style=getComputedStyle(el);
 const result={rect,opacity:Number(style.opacity)};
 if(el.matches('h3,.stackName')){
  result.fontSize=style.fontSize;
  result.fontWeight=style.fontWeight;
  if(el.matches('h3')){
   // Measure the words, not the heading's changing alignment and padding.
   const range=document.createRange();
   range.selectNodeContents(el);
   result.rect=range.getBoundingClientRect();
  }
 }
 return result;
}

// Animate relative to the nearest moving parent. Each pair of edges follows
// the same curve. Nothing scales a child twice or stretches a square glyph.
function frame(item,snapshot,root){
 const {el,parent}=item;
 const state=snapshot.get(el);
 if(!state)return null;
 const {rect,opacity,fontSize,fontWeight}=state;
 const base=snapshot.get(parent)?.rect??root;
 const x=rect.left-base.left-parent.clientLeft,y=rect.top-base.top-parent.clientTop;
 if(item.heading)return {
  transform:translate(x+rect.width/2,y+rect.height/2)+' translate(-50%,-50%)',
  opacity,fontSize,fontWeight
 };
 const geometry={left:x+'px',top:y+'px',width:rect.width+'px',height:rect.height+'px'};
 return item.label?{...geometry,opacity,fontSize,fontWeight}:geometry;
}

// When whole rows become columns, two straight diagonal paths would cross.
// Make room sideways before bringing the rows together. At the bend every
// group has its compact width but still occupies a separate row.
function turn(stack,expanded,compact,root){
 const slots=new Map();
 const progress=.58;
 const top=el=>expanded.get(el).rect.top*(1-progress)+compact.get(el).rect.top*progress;
 const lanes=[...stack.querySelectorAll('.stackLane')];
 const pairs=[...stack.querySelectorAll('.stackPair')];
 const vertical=(layout)=>layout.get(lanes[0]).rect.top!==layout.get(lanes[1]).rect.top;
 let y=top(pairs[0]);
 const slot=(el,at,height)=>{
  const rect=compact.get(el).rect;
  slots.set(el,{top:at-root.top+'px',height:height+'px'});
  return at+height+6;
 };
 if(vertical(expanded)&&!vertical(compact)){
  y=top(lanes[0]);
  for(const lane of lanes)y=slot(lane,y,compact.get(lane).rect.height);
 }
 for(const pair of pairs){
  const [first,second]=pair.children;
  const a=compact.get(first).rect,b=compact.get(second).rect;
  slots.set(second,{top:a.height+3+'px'});
  y=slot(pair,y,a.height+b.height+5);
 }
 return {slots,progress,bottom:y-6};
}

export function stackTransition({deck,panel,reduced}){
 const body=document.getElementById('mapBody'),map=document.getElementById('mapStage');
 const stack=document.getElementById('stackMap'),example=document.getElementById('stackExample');
 const boxes='.stackPair,[role=toolbar],button';
 const items=[...stack.querySelectorAll(boxes+',h3,.stackName,button svg,.stackRail')].map(el=>({
  el,parent:el.parentElement.closest(boxes)||stack,
  row:el.closest('.stackLane,.stackPair'),heading:el.matches('h3'),label:el.matches('.stackName'),
  tile:el.matches('button,button svg')
 }));
 const snapshot=()=>new Map(items.map(({el})=>[el,read(el)]));
 let active=[],width;
 function stop(){
  for(const animation of active)animation.cancel();
  active=[];
  stack.classList.remove('reflowing');
  stack.style.removeProperty('height');
  deck.style.removeProperty('width');
  deck.inert=false;
  deck.hidden=panel.hidden=!body.classList.contains('hasCard');
  stack.dispatchEvent(new Event('aiur:stack-layout'));
 }
 reduced.addEventListener('change',()=>{if(reduced.matches&&active.length)stop()});
 new ResizeObserver(()=>{if(active.length&&stack.offsetWidth!==width)stop()}).observe(stack);
 return detail=>{
  if(body.classList.contains('hasCard')===detail)return;
  const animate=document.documentElement.classList.contains('ready')&&!reduced.matches;
  const before=animate&&snapshot(),oldMap=animate&&box(map),oldPanel=animate&&read(panel);
  const oldBottom=animate&&box(stack.querySelector('.stackPair:last-child')).bottom;
  const reversing=active.length>0;
  if(reversing)stop();
  body.classList.toggle('hasCard',detail);
  deck.hidden=panel.hidden=!detail&&!animate;
  if(!animate)return;
  if(!detail){
   deck.inert=true;
   deck.style.width=oldPanel.rect.width+'px';
  }
  const after=snapshot(),root=box(stack),nextMap=box(map),target=box(panel);
  const bend=!reversing&&turn(stack,detail?before:after,detail?after:before,root);
  const offset=bend&&(detail?bend.progress:1-bend.progress);
  // Resolve every border offset before the first style write. Interleaving
  // clientLeft reads with animation setup forces a layout for each icon.
  const paths=items.map(item=>[item,frame(item,before,root),frame(item,after,root)]);
  width=stack.offsetWidth;
  stack.style.height=root.height+'px';
  stack.classList.add('reflowing');
  const move=(el,frames)=>{
   const animation=el.animate(frames,timing);
   active.push(animation);
   return animation;
  };
  const fade=(el,a,b)=>{
   const from=a??{...b,opacity:0},to=b??{...a,opacity:0};
   // Retire names while there's still space. Reveal them only as it returns.
   move(el,detail?[from,{...to,opacity:0,offset:.23},{...to,opacity:0}]:
    [from,{...from,offset:.64},to]);
  };
  for(const [item,a,b] of paths){
   if(!a&&!b)continue;
   if(item.label||!a||!b)fade(item.el,a,b);
   else if(bend&&bend.slots.has(item.row)){
    const mid={...(detail?b:a),...bend.slots.get(item.el),offset};
    move(item.el,[a,mid,b]);
   }
   else if(!reversing&&item.tile){
    // Spread across columns before rows meet, especially on narrow phones.
    // The top and height continue unbroken. The glyph keeps its aspect ratio.
    const compact=detail?b:a;
    const horizontal={offset,left:compact.left};
    if(item.el.matches('button'))horizontal.width=compact.width;
    move(item.el,[a,horizontal,b]);
   }else move(item.el,[a,b]);
  }
  if(nextMap.width&&oldMap.width){
   const offset=translate(oldMap.left-nextMap.left,oldMap.top-nextMap.top);
   move(map,[{transform:offset+' scale('+oldMap.width/nextMap.width+')'},{transform:'none'}]);
  }
  // The detail follows the bottom edge. Its wrapper keeps the final scroll
  // destination so mobile browsers reveal the right title during the move.
  const start=oldPanel?.rect;
  const from=translate((start?.left??target.left)-target.left,(start?.top??oldBottom+12)-target.top);
  const to=translate(0,detail?0:root.bottom+12-target.top);
  const first={transform:from,opacity:oldPanel?.opacity??0},last={transform:to,opacity:detail?1:0};
  const card=move(panel,bend?[first,{transform:translate(0,bend.bottom+12-target.top),opacity:0,offset},last]:[first,last]);
  if(!detail)move(example,[{opacity:0},{opacity:0,offset:.72},{opacity:1}]);
  card.onfinish=()=>{if(active.includes(card))stop()};
 };
}
