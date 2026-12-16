// Read-only catalog demonstration. This module never connects to an MCP server.
import {skillAliases} from './home/trials.js';
import {sampleResult} from './operations.js';
const title=x=>x.proposedName||x.name;
export function pilot(plan){
 return plan.list.flatMap(x=>(x.operations||[]).filter(op=>op.bindings.mcp).map(op=>({owner:x.id,title:title(x),...op,tool:op.bindings.mcp}))).sort((a,b)=>a.tool.localeCompare(b.tool));
}
export function previewTools(tools,{enabled,grants,transport}){
 if(!['local','remote'].includes(transport))return [];
 return tools.filter(x=>enabled.includes(x.owner)&&grants.includes(x.grant));
}
export function mcpSections(d,plan,esc){
 const s=d.mcpPolicy,tools=pilot(plan);
 const options=xs=>xs.map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v)+'</option>').join('');
 const refs=key=>'<div class="wrap">'+s.refs[key].map(([t,url])=>'<a class="source" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(t)+'</a>').join('')+'</div>';
 const more=(label,body)=>'<details class="ifMore"><summary>'+esc(label)+'</summary>'+body+'</details>';
 const p=v=>'<p>'+esc(v)+'</p>';
 const dl=rows=>'<dl class="ifRows">'+rows.map(([t,v])=>'<div><dt>'+esc(t)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>';
 const cards=tools.map(t=>more(t.purpose,dl([['Proposed name',t.tool],['Owner',t.title+' · '+t.id],['Input',t.args],['Result',t.returns],['Permission',t.grant]])+refs(t.example))).join('');
 const scope=`<div class="ifDemo" id="mcpDemo">
   <div class="mini">Interactive example · no live data</div>
   <h3>Which tools would this agent see?</h3>
   <div class="mcFields"><label>Connection<select id="mcConnection">
   <option value="remote">Remote · no local CLI</option><option value="local">Local · stdio</option><option value="none">No MCP connection</option></select></label>
   <label>Agent access<select id="mcAccess"><option value="all">Both reads</option>${options(tools.map(t=>[t.grant,t.title+' only']))}<option value="none">No grants</option></select></label></div>
   <fieldset><legend>Enabled components</legend>
   ${tools.map(t=>'<label><input type="checkbox" checked value="'+t.owner+'">'+esc(t.title)+'</label>').join('')}</fieldset>
   <div id="mcResult" aria-live="polite"></div>
   <details><summary>Show the inputs and outputs</summary>${cards}</details>
  </div>`;
 const C=s.examples.capacity;
 const summary=scope+
  '<h3>Three questions with different answers</h3>'+
  dl([['Limits','GET /api/v1/usage/accounts exposes window readings and resets. Return an allowed account alias and observed figures. Omit identity fields, diagnostics and raw account records. A percentage is not an absolute token count.'],
      ['Consumption','GET /api/v1/:id/usage reads the ledger for a repository-qualified ticket. Use its totals once. Keep provider-reported cost, API-equivalent estimates and coverage distinct. A compacted ticket may be unresolvable.'],
      ['Capacity','GET /api/v1/capacity includes scheduling policy. In a separate test fixture, '+C.remaining_percent+'% observed becomes '+C.projected_percent+'% projected after '+C.open_holds+' holds, below a '+C.reserve_percent+'% reserve. A missing reading stays unknown. Consider this read next for placement questions.']])+
  more('How the pilot can reuse existing data',
    p('Start with authorized HTTP for existing installations. OGM already shares a capacity read across concurrent callers. Keep working HTTP integrations. A remote MCP connection mainly helps a caller that lacks a suitable direct tool.')+
    p('For V1, give Quota Monitor and Usage Ledger their own read functions. Aiur already exposes provider records outside the CLI, but the accounts and provider controllers still use CLI helpers to prepare results. Put that reusable logic beside the owner. Both MCP and HTTP can call it without a CLI dependency.')+refs('quota')+refs('ticket')+refs('capacity'))+
  '<h3>Where the current servers stop</h3>'+
  p('Aiur lists 18 baseline worker tools through 15 handlers. A publication tool appears in a particular mode. The list covers worker coordination and has no dedicated quota or ticket-usage read. Keep the existing local server bound to its run. In particular, aiur_read_messages acknowledges messages as it reads them.')+
  p('Khala already has local and remote MCP support in source. Its remote tools are status, read, join, send and event. The reviewed authorization flow accepts ChatGPT’s client only. The agent host holds channel keys and each channel requires approval. Remote reads happen while the agent runs. They do not wake an idle agent.')+
  more('Why a direct Khala connection matters',
    p('Use the existing Khala endpoint where the specific client is supported. Keep credentials, consent and channel state there. Installing a CLI in a managed execution environment need not register a tool in the surrounding chat. Check the actual tool list, permitted audience and live read before claiming support.')+
    p('If another client needs remote access, extend and test Khala’s own client support. Avoid copying keys or proxying plaintext through a central Aiur host. Treat posting, membership changes and background notification as separate decisions.')+refs('khala'))+
  more('Aiur worker evidence',p('One module list already supplies operation specifications and execution. Preserve that reuse. The general host can bind each owner explicitly and omit worker-only operations. Keep tool-free contexts isolated even if another project opts in.')+refs('worker'))+
  more('Protocol and client evidence',p('The Model Context Protocol lets a client discover and call a server’s tools. Availability can reflect the caller’s grants. Use a short stable list and compact structured results. No opaque universal command. Start with tools. Add resources or prompt templates only for a proven client need, using the same records and skills.')+
       p('GitHub’s server demonstrates selectable tool sets and a read-only mode. Claude Code and Codex hosts document local and remote transports. Hosted chats have their own connector rules. Test each client separately and use its supported connection and authorization flow.')+refs('clients'))+
  more('How to prove this is worth maintaining',dl(s.checks))+
  '<p class="mcScope">Source and fixture review · December 15, 2026. The demo models selection. No live client, package release, connection or speed claim was verified.</p>';
 const shared=dl(s.design.slice(1))+
  '<h3>Which parts repeat?</h3><div class="mcGrid"><div><strong>Host</strong><strong>Component supplies</strong><strong>Host supplies</strong></div>'+
  s.roles.map(row=>'<div>'+row.map((v,i)=>i===0?'<strong>'+esc(v)+'</strong>':'<span><small>'+(i===1?'Component supplies':'Host supplies')+'</small>'+esc(v)+'</span>').join('')+'</div>').join('')+'</div>'+
  '<h3>A concrete boundary</h3>'+p('Quota Monitor can ship a settings schema, a quota read, a CLI command, a dashboard widget, an optional MCP binding and a skill. A program using only the read imports none of the other hosts. The server may publish just the read. Neither client calculates a second quota.')+
  p('An operation has many callers. Each host accepts many contributions. These are roles, not permanent categories. Configuration, for example, combines settings and can also offer a redacted setting lookup to another host.')+
  more('What belongs in the MCP slot?',p(s.component)+p(s.scope)+p(s.effect)+
    p('Use the official SDK for the chosen runtime. Start with an explicit list of selected component exports. Keep any SDK-specific binding optional. Use one address per trust boundary, not a single hub for every provider or one process per package. The Machine Gateway is a possible place to run a service. It is not a prerequisite.')+
    p('MCP Builder is a skill with shared examples and tests. Claude Code already offers server scaffolding. Reuse a native builder where available and test the result against direct use. The builder has no role during a call.')+refs('pattern'));
 const filter='<div class="mcFields"><label>Find a component<input id="mcQuery" type="search" placeholder="Try chat, quota or SDK" autocomplete="off"></label><label>Proposed role<select id="mcRole"><option value="">All roles</option>'+options(Object.entries(s.routes).map(([k,n])=>[k,n+' · '+plan.list.filter(x=>x.mcp.route===k).length]))+'</select></label></div>'+
  '<p id="mcCount" role="status"></p><div id="mcRows"></div><button type="button" id="mcMore" class="control">Show more</button>';
 return [
 ['mcp','MCP access','plug','Give an agent one tool without a local install',[s.principle,s.host],[['Follow an operation','#design/operations'],['How slots work','#design/contributions'],['Component decisions','#design/mcp-map'],['Draft a request','#guide/standalone/mcp-pilot'],['Build Order · BO-53','#build-order/BO-53']],['mcp-server','group-quota','group-usage','group-chat'],summary],
 ['contributions','Shared pattern','layers','Share the operation. Keep the hosts small.',[s.design[0][1]],[['Follow an operation','#design/operations'],['Interface scenarios','#design/interfaces'],['Ownership audit','#consolidation/owners'],['Dashboard slots','#design/dashboard-slots'],['MCP access','#design/mcp']],['shared-contracts','configuration','mcp-server','mcp-builder'],shared],
 ['mcp-map','MCP by component','list','Which components need an MCP tool?',['This is a design recommendation for each of the '+plan.list.length+' proposals. Start with two read operations. The rest can wait for evidence that a direct binding improves a real task. The classifications describe the first useful route, not a ban on future integrations.'],[['Read the spike','#design/mcp'],['Automation spectrum','#spectrum']],[],filter]
 ];
}
export function bindMcp(d,plan,esc,$){
 const s=d.mcpPolicy,tools=pilot(plan), el=$('#mcpDemo');
 function draw(){
  const transport=$('#mcConnection').value,grant=$('#mcAccess').value;
  const choices={transport,enabled:[...el.querySelectorAll('input:checked')].map(x=>x.value),grants:grant==='all'?tools.map(x=>x.grant):[grant]};
  const visible=previewTools(tools,choices);
  const paths={remote:'Streamable HTTP · an authorized service runs near the data. No Aiur software runs on the client.',local:'Stdio · the client starts a local server process. It needs that executable even if the Aiur CLI is absent.',none:'No MCP connection. Check for an existing authorized integration or ask for a dated export. A skill cannot grant access.'};
  $('#mcResult').innerHTML='<div class="mcHeading">'+(transport==='none'?'Unavailable':visible.length+' '+(visible.length===1?'tool':'tools')+' visible')+'</div><p>'+esc(paths[transport])+'</p>'+
   visible.map(x=>'<div class="mcItem"><code>'+esc(x.tool)+'</code><strong>'+esc(x.purpose)+'</strong><p>'+esc(sampleResult(x))+'</p></div>').join('')+
   (transport!=='none'&&!visible.length?'<p>No selected tool matches this grant. A direct call to an unavailable operation stays denied.</p>':'')+
   (visible.length?'<small>Examples from different repository fixtures. These are not readings from your accounts.</small>':'');
 }
 el.onchange=draw;draw();
 let count=5;
 const ranks=Object.keys(s.routes),rows=plan.list.slice().sort((a,b)=>ranks.indexOf(a.mcp.route)-ranks.indexOf(b.mcp.route)||title(a).localeCompare(title(b)));
 function show(){
  const key=$('#mcRole').value,words=$('#mcQuery').value.trim().toLowerCase().split(/\s+/);
  const shown=rows.filter(x=>(!key||x.mcp.route===key)&&words.every(w=>[title(x),x.id,x.skill,...skillAliases(x),x.short,x.mcp.note,...(x.operations||[]).map(op=>op.bindings.mcp),x.name,...(x.members||[]).map(m=>m.name)].join(' ').toLowerCase().includes(w)));
  $('#mcCount').textContent=shown.length?'Showing '+Math.min(count,shown.length)+' of '+shown.length:'No matching components. Clear the search or try another role.';
  $('#mcRows').innerHTML=shown.slice(0,count).map(x=>'<div class="mcEntry"><div><a href="#components/'+x.id+'">'+esc(title(x))+'</a><small>'+esc(s.routes[x.mcp.route])+'</small></div><p>'+esc(x.mcp.note)+'</p></div>').join('');
  $('#mcMore').hidden=shown.length<=count;
 }
 $('#mcRole').onchange=$('#mcQuery').oninput=()=>{count=5;show()};
 $('#mcMore').onclick=()=>{count+=10;show()};show();
}
