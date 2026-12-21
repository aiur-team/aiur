// The same buttons move between the labelled stack and the compact map.
// Measure once at either end so no frame of the animation needs layout reads.
export function stackTransition({deck,panel,reduced}){
 const body=document.getElementById('mapBody'),map=document.getElementById('mapStage');
 const stack=document.getElementById('stackMap');
 const moving=[map,...stack.querySelectorAll('button svg')];
 const bounds=()=>moving.map(el=>el.getBoundingClientRect());
 let active=[];
 function stop(){
  for(const animation of active)animation.cancel();
  active=[];
 }
 reduced.addEventListener('change',stop);
 return detail=>{
  if(body.classList.contains('hasCard')===detail)return;
  const animate=document.documentElement.classList.contains('ready')&&!reduced.matches;
  const before=animate&&bounds();
  stop();
  body.classList.toggle('hasCard',detail);
  deck.hidden=panel.hidden=!detail;
  if(!animate)return;
  const after=bounds();
  const move=(el,frames)=>active.push(el.animate(frames,{duration:360,easing:'cubic-bezier(.22,.7,.24,1)'}));
  moving.forEach((el,i)=>{
   if(!before[i].width||!after[i].width)return;
   const x=before[i].left-after[i].left,y=before[i].top-after[i].top;
   const scale=el===map?before[i].width/after[i].width:1;
   if(!x&&!y&&scale===1)return;
   move(el,[{transform:`translate(${x}px,${y}px) scale(${scale})`},{transform:'none'}]);
  });
  if(detail)move(deck,[{opacity:0,transform:'translateY(20px)'},{opacity:1,transform:'none'}]);
  else for(const name of stack.querySelectorAll('.stackName')){
   move(name,[{opacity:0,offset:.22},{opacity:1}]);
  }
 };
}
