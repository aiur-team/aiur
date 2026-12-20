import './backdrop.css';
import {strokes} from './glyphs.js';

// Let the SVG repeat a single tile of catalog icons at any section size.
// Moving it by one tile loops seamlessly without a frame handler.
export function backdrop(section,components){
 const columns=6,cell=96,width=columns*cell;
 const icons=components.map(({icon},i)=>{
  const row=Math.floor(i/columns);
  const x=i%columns*cell+(row%2?54:6),y=row*cell+30;
  return `<path transform="translate(${x} ${y}) scale(1.5)" d="${strokes[icon]}"/>`;
 }).join('');
 section.insertAdjacentHTML('afterbegin',`<svg id="drift" aria-hidden="true" focusable="false" style="--tile:${width}px">
  <defs><pattern id="catalog-icons" width="${width}" height="${Math.ceil(components.length/columns)*cell}"
   patternUnits="userSpaceOnUse" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
   ${icons}
  </pattern></defs>
  <rect width="100%" height="100%" fill="url(#catalog-icons)"/>
 </svg>`);
}
