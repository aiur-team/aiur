import {glyph} from './glyphs.js';
// All surfaces read the same proposed choices. An empty array means no saved options.
export function settingTerms(s){
 return s?[...s.options,s.example].join(' '):'';
}
export function settingView(s,esc,expanded=false){
 if(!s)return '';
 const label=s.options.length?s.options.join(' · '):'No saved settings';
 const text=esc(label);
 if(!expanded)return `<span class="settingLine" title="${esc(s.example)}">${glyph('adjustments-horizontal',16)}<span class="settingNames">${text}</span><span class="settingBrief">${esc(s.options[0]||'No settings')}</span></span>`;
 return `<div class="settingDetail">
   <div>${glyph('adjustments-horizontal',18)}<b>Configuration</b></div>
   <ul>${(s.options.length?s.options:['No saved settings']).map(opt=>'<li>'+esc(opt)+'</li>').join('')}</ul>
   <p>${esc(s.example)}</p>
 </div>`;
}
