// Local yard coordinates. Both vehicles face +X and rotate around their axle midpoint.
const ink='#07162b', chrome='#b8e8ff';
const mirror=s=>s+'<g transform="scale(1 -1)">'+s+'</g>';
const ends=s=>s+'<g transform="scale(-1 1)">'+s+'</g>';
const bolt=(x,y)=>`<circle cx="${x}" cy="${y}" r="1.45" fill="${chrome}" stroke="${ink}" stroke-width=".85"/>`;

function underframe(half,axle,width){
 const trucks=ends(mirror(`<g transform="translate(${axle} ${width-5})">
   <rect x="-12" y="-8" width="24" height="10" rx="2" fill="#364f72" stroke="${ink}" stroke-width="2"/>
   ${ends(`<rect x="4" y="-6" width="7" height="10" rx="1.7" fill="#12263f" stroke="${ink}" stroke-width="2"/>
   <path d="M5 -4V2H10" fill="none" stroke="#56799b" stroke-width="1.6"/>`)}
   <rect x="-3" y="-3" width="6" height="6" rx="1" fill="#557aa1" stroke="${ink}" stroke-width="1.4"/>
 </g>`));
 const hitches=ends(`<g transform="translate(${half} 0)">
   <path d="M-7 -7H-1V-3H5V3H-1V7H-7Z" fill="#445b78" stroke="${ink}" stroke-width="2"/>
   <rect x="2" y="-5" width="4" height="10" rx="1.4" fill="#7496ae" stroke="${ink}" stroke-width="1.6"/>
 </g>`);
 return trucks+hitches;
}

export function trainDefinitions(){
 return `
 <g id="yard-locomotive" stroke-linejoin="round" stroke-linecap="round">
  <linearGradient id="yard-casing" x2="0" y2="1">
    <stop stop-color="#345480"/><stop offset=".11" stop-color="#95ccf5"/>
    <stop offset=".29" stop-color="#477fac"/><stop offset=".6" stop-color="#315889"/>
    <stop offset=".91" stop-color="#18345c"/><stop offset="1" stop-color="#46658c"/>
  </linearGradient>
  <linearGradient id="yard-glass" x1="0" x2="1" y1="0" y2=".45">
    <stop stop-color="#0564c4"/><stop offset=".52" stop-color="#09dafa"/><stop offset="1" stop-color="#aaffff"/>
  </linearGradient>
  ${underframe(50,30,28)}
  <path d="M-49 -18L-43 -23H29L41 -19L49 -10V10L41 19L29 23H-43L-49 18Z" fill="url(#yard-casing)" stroke="${ink}" stroke-width="2.8"/>
  <path d="M-47 -15V15M-44 -20H22L38 -17L46 -10" stroke="${chrome}" stroke-width="1.5" fill="none"/>
  ${mirror(`<path d="M-44 -17H25L36 -14L28 -10H-44Z" fill="#112849" stroke="${ink}" stroke-width="1.8"/>
    <path d="M-41 -16h6l-4 5h-6ZM-31 -16h6l-4 5h-6ZM-21 -16h6l-4 5h-6Z" fill="#ffae43"/>
    <path d="M-9 -14H11" stroke="#4ce5ff" stroke-width="2"/>
    <path d="M15 -15L21 -19H29L22 -14Z" fill="#365889" stroke="${ink}" stroke-width="1.3"/>
    ${bolt(-39,-20)+bolt(-6,-20)+bolt(10,-20)}
    <rect x="-49" y="-14" width="4" height="7" rx="1.5" fill="#ff6e45" stroke="${ink}" stroke-width="1.3"/>`)}
  <rect x="-42" y="-10" width="34" height="20" rx="3" fill="${ink}" stroke="#96bbdc" stroke-width="1.4"/>
  <path d="M-37 -7V7M-32 -7V7M-27 -7V7M-22 -7V7M-17 -7V7M-12 -7V7" stroke="#4e739a" stroke-width="2.6"/>
  <path d="M-38 -7H-12" stroke="#a4cce6" stroke-width="1.1"/>
  <path d="M-4 -10H10L15 -5V5L10 10H-4L-7 7V-7Z" fill="#163d76" stroke="${ink}" stroke-width="2"/>
  <path d="M-2 -7H9L12 -4" fill="none" stroke="#6aabed" stroke-width="1.5"/>
  <path d="M-4 4L4 -5V-1L12 -4L3 6V2Z" fill="#8cf6ff"/>
  <path d="M15 -11L24 -17L35 -14L41 -7V7L35 14L24 17L15 11Z" fill="${ink}" stroke="#87aed2" stroke-width="1.65"/>
  ${mirror(`<path d="M19 -2V-10L25 -14L34 -11L38 -6V-2Z" fill="url(#yard-glass)"/>
    <path d="M24 -12L32 -10L36 -6M21 -7L25 -4" fill="none" stroke="#c0ffff" stroke-width="1.6"/>
    <path d="M36 -16L44 -11" stroke="${ink}" stroke-width="6"/>
    <path d="M36 -16L44 -11" stroke="#ffb651" stroke-width="3.4"/>
    <rect x="42" y="-9.5" width="6.8" height="6.7" rx="2" fill="#8af4ff" stroke="${ink}" stroke-width="1.8"/>
    <path d="M46 -7.6V-4.8" stroke="#fff" stroke-width="2.8"/>`)}
  <path d="M43 0H48" stroke="${ink}" stroke-width="2"/>
 </g>
 <g id="yard-wagon" stroke-linejoin="round" stroke-linecap="round">
  ${underframe(39,24,29)}
  <path d="M-38 -19L-32 -25H32L38 -19V19L32 25H-32L-38 19Z" fill="#345584" stroke="${ink}" stroke-width="2.5"/>
  <rect x="-26" y="-24" width="52" height="48" rx="2" fill="#1a324e" stroke="${ink}" stroke-width="1.4"/>
  ${ends(`<path d="M27 -22H31L36 -17V17L31 22H27Z" fill="#7697bb" stroke="${ink}" stroke-width="1.6"/>
    <rect x="28" y="-13" width="7" height="26" rx="1.5" fill="${ink}"/>
    <path d="M29 -11L34 -7V-2L29 -6ZM29 -2L34 2V7L29 3ZM29 7L34 11H29Z" fill="#ffb24e"/>
    ${mirror(bolt(30,17)+`<path d="M16 24H26V27H16Z" fill="#8cc9ef" stroke="${ink}" stroke-width="1.5"/>`)}`)}
  ${mirror(`<path d="M-13 -25H13" stroke="#9cc9ed" stroke-width="2"/>
   <path d="M-5 -25H5" stroke="#4de6ff" stroke-width="2.5"/>`)}
 </g>`;
}
