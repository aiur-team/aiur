// Shared light, metal and safety markings in the factory scene.
export const definitions=`<defs>
 <radialGradient id="fm-glow"><stop stop-color="#80f6ff" stop-opacity=".82"/><stop offset=".35" stop-color="#0399ff" stop-opacity=".34"/><stop offset="1" stop-color="#1563ff" stop-opacity="0"/></radialGradient>
 <radialGradient id="fm-amber"><stop stop-color="#fff2a4"/><stop offset=".4" stop-color="#ff9328" stop-opacity=".55"/><stop offset="1" stop-color="#ff9f33" stop-opacity="0"/></radialGradient>
 <linearGradient id="fm-steel"><stop stop-color="#263859"/><stop offset=".23" stop-color="#698bae"/><stop offset=".55" stop-color="#34537b"/><stop offset="1" stop-color="#162743"/></linearGradient>
 <linearGradient id="fm-glass" x2="0" y2="1"><stop stop-color="#1875ff" stop-opacity="0"/><stop offset="1" stop-color="#35f2ff" stop-opacity=".52"/></linearGradient>
 <pattern id="fm-warn" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="skewX(-30)">
 <rect width="10" height="10" fill="#13203a"/><rect width="5" height="10" fill="#ffc469"/></pattern>
 </defs>`;
