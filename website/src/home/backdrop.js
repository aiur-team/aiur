import './backdrop.css';
import {strokes} from './glyphs.js';

export function backdrop(section,components){
 const paths=[...new Set(components.map(({icon})=>strokes[icon]).filter(Boolean))];
 if(!paths.length)return;
 section.insertAdjacentHTML('afterbegin',`<svg id="drift" aria-hidden="true" focusable="false">
  <defs><pattern id="catalog-icons" patternUnits="userSpaceOnUse" fill="none" stroke="currentColor"
   stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
   ${paths.map(d=>`<path d="${d}"/>`).join('')}
  </pattern></defs>
  <rect width="100%" height="100%" fill="url(#catalog-icons)"/>
 </svg>`);
 const svg=section.querySelector('#drift'),pattern=svg.querySelector('pattern');
 const cell=96,speed=9,halfIcon=18;
 let layoutWidth=0;
 new ResizeObserver(()=>{
  const {width,height}=section.getBoundingClientRect();
  if(!width||!height)return;
  pattern.setAttribute('height',Math.ceil(height));
  // Revealing a card changes the height. Keep icons on their original tracks.
  if(width===layoutWidth)return;
  layoutWidth=width;
  // Spread unique icons over staggered rows. Leave a full cell offscreen
  // so each icon exits completely before it returns at the opposite edge.
  const spacing=Math.max(cell,Math.sqrt((width+cell)*height/paths.length));
  const rows=Math.min(paths.length,Math.max(1,Math.round(height/spacing)));
  const tile=Math.max(Math.ceil(width)+cell,Math.ceil(paths.length/rows)*cell);
  pattern.setAttribute('width',tile);
  svg.style.setProperty('--tile',tile+'px');
  svg.style.setProperty('--duration',tile/speed+'s');
  for(let row=0;row<rows;row++){
   const start=Math.round(row*paths.length/rows),end=Math.round((row+1)*paths.length/rows);
   const offset=row%2 ? .75 : .25;
   const y=Math.round((row+.5)*height/rows)-halfIcon;
   for(let i=start;i<end;i++){
    const x=Math.round((i-start+offset)*tile/(end-start))-halfIcon;
    pattern.children[i].setAttribute('transform',`translate(${x} ${y}) scale(1.5)`);
   }
  }
 }).observe(section);
}
