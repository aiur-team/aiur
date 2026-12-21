import {modelMark} from './model-marks.js';
import {providerMarks} from './provider-marks.js';

const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

// Show each logo once. A provider can implement just one part of a group.
export function groupProviders(members){
 const marks=new Map();
 for(const member of members)for(const {mark,name,use} of member.providers??[]){
  if(!marks.has(mark))marks.set(mark,{mark,name,uses:new Set()});
  marks.get(mark).uses.add(use);
 }
 return [...marks.values()].map(({mark,name,uses})=>({mark,name,use:[...uses].join('. ')}));
}

function logo(mark){
 const path=providerMarks.get(mark);
 const symbol=path?`<path fill="currentColor" fill-rule="${mark==='openai'?'evenodd':'nonzero'}" d="${path}"/>`
  :modelMark(mark);
 if(!symbol)throw new Error('Missing provider mark for '+mark);
 return `<svg aria-hidden="true" width="16" height="16" viewBox="${path?'0 0':'-12 -12'} 24 24">${symbol}</svg>`;
}

export function providerTags(providers){
 if(!providers?.length)return '';
 const tags=providers.map(({mark,name,use})=>
  `<span class="providerTag" title="${escape(use)}" aria-description="${escape(use)}">${logo(mark)}${escape(name)}</span>`).join('');
 return `<dl class="providerList" aria-label="Planned providers"><dt>Providers <small>Planned</small></dt><dd>${tags}</dd></dl>`;
}
