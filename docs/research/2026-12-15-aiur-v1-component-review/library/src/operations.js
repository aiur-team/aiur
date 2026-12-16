// The design preview renders examples owned by each feature. No network or worker calls.
export function sampleResult(op){
 const f=op.fixture;
 if(op.example==='quota')return 'Five-hour usage '+f.five_hour_percent+'% · weekly usage '+f.weekly_percent+'%. The source test supplies no reset times. Report those as unknown.';
 if(op.example==='ticket')return 'Ticket '+f.ticket.owner+'/'+f.ticket.repository+' #'+f.ticket.identifier+' · '+f.totals.tokens.input+' input and '+f.totals.tokens.output+' output tokens. The same numbers appear under the run. Count them once.';
 if(op.example==='request')return 'Request '+f.request_id+' · revision '+f.revision+' · “'+f.question+'” Awaiting a Command.';
 if(op.example==='command')return 'Command '+f.command_id+' · '+f.responder+' answered Request '+f.request_id+' at revision '+f.revision+' · “'+f.choice+'”';
 throw Error('No sample for '+op.id);
}
const clients=[
 ['cli','CLI','Parse flags and print text or JSON. Call the owner directly or use its scoped client.'],
 ['mcp','MCP','Expose the selected tool to a permitted caller. Check scope again on each call. Return the safe subset.'],
 ['dashboard','Dashboard','Mount the feature’s panel. Inject a client with the required permissions. In a browser, the Web API reaches the owner.'],
 ['client','Direct package','Call from typed Node or use the native library. No host, shell, daemon or server is needed for a supplied snapshot.'],
 ['http','Web API','Authenticate, resolve the target and invoke the owner. Map errors to HTTP and preserve compatible wire formats.'],
 ['tui','TUI','Load a selected view or present the typed result in a terminal. Keep keyboard handling here.']
];
const rows=(data,esc)=>'<dl class="ifRows">'+data.map(([label,t])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(t)+'</dd></div>').join('')+'</dl>';
const links=(data,esc)=>'<div class="wrap">'+data.map(([title,url])=>'<a class="source" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(title)+'</a>').join('')+'</div>';
const more=(name,body)=>'<details class="ifMore"><summary>'+name+'</summary>'+body+'</details>';
const options=(a,esc)=>a.map(([id,label])=>'<option value="'+esc(id)+'">'+esc(label)+'</option>').join('');
const ops=plan=>plan.list.flatMap(owner=>(owner.operations||[]).map(op=>({op,owner}))).sort((a,b)=>a.op.id.localeCompare(b.op.id));
export function operationSections(d,plan,esc){
 const a=d.operationAudit;
 const demo='<div class="ifDemo" id="opDemo"><div class="mini">Proposed call path · example data</div>'+
 '<div class="mcFields"><label>Operation<select id="opName">'+options(ops(plan).map(({op})=>[op.id,op.label]),esc)+'</select></label>'+
 '<label>Caller<select id="opCaller">'+options(clients,esc)+'</select></label></div>'+
 '<div id="opPath" aria-live="polite"></div></div><div id="opSource"></div>'+
 '<h3>Which way do imports go?</h3><p>The application selects a host and feature bindings. Each binding depends on the operation’s public contract and the small interface for its host. Only the local or server binding loads the implementation. The core imports no client. Shared Contracts supplies formats and tests. It holds no feature logic.</p>'+
 rows(a.wiring,esc)+more('How to keep the packages small','<p>Start with ordinary Cargo and npm exports. Use a typed Node entry for Rust code. Split a view or adapter into its own install when it brings a heavy dependency or a different release cycle. The host knows a slot type. Only the product assembling the app needs to know which features to include.</p><p>Build Order arrows describe integration checks. They never install a dashboard in a library. Test a direct call first, then the hosts independently with the same example.</p>');
 const audit='<h3>What to record before a rewrite</h3>'+rows(a.audit,esc)+
 '<h3>What the current source tells us</h3>'+rows(a.evidence,esc)+
 '<p class="mcScope">'+esc(a.status)+'</p>'+more('Evidence at '+esc(a.revision.slice(0,8)),links(a.refs,esc));
 return [
  ['operations','Core operations','code','One operation, several ways to use it',[a.direction],[['Review the audit','#design/interface-audit'],['Shared pattern','#design/contributions'],['Package support','#design/distribution']],['group-quota','group-usage','request','shared-contracts'],demo],
  ['interface-audit','Interface audit','list','Find work hidden in a client',[d.standalone.composition.inventory],[['Trace a read','#design/operations'],['Ownership audit','#consolidation/owners'],['Code health ticket','#build-order/BO-12'],['Consumer tests','#build-order/BO-77']],['group-code-health','group-testing'],audit]
 ];
}
export function pathPreview(op,owner,ticket,caller,esc){
 const [,name,action]=clients.find(([key])=>key===caller);
 if(!op.bindings[caller])return '<p class="mcScope">'+esc(name)+' is outside the proposed pilot for '+esc(op.id)+'. No action was taken.</p>';
 const path=[['Caller',name,op.bindings[caller],action],['Owner',owner.name,op.id,op.returns],['Input','Data source',op.input,op.args]];
 return '<ol class="opSteps">'+path.map(([kind,title,entry,detail])=>'<li><b>'+esc(title)+'</b><code>'+esc(entry)+'</code><p>'+esc(detail)+'</p></li>').join('')+'</ol>'+
  '<div class="opExample"><strong>Same example result</strong><p>'+esc(sampleResult(op))+'</p></div>'+
  '<div class="wrap"><a class="chosen" href="#components/'+owner.id+'">'+esc(owner.name)+'</a><a class="source" href="#build-order/'+ticket.id+'">Build Order · '+ticket.id+'</a></div>';
}
export function bindOperations(plan,tickets,esc,$){
 const all=ops(plan),name=$('#opName'),caller=$('#opCaller');
 const slug=location.hash.split('/')[2];
 if(all.some(x=>x.op.id===slug))name.value=slug;
 function refresh(){
  const {op,owner}=all.find(x=>x.op.id===name.value),ticket=tickets.get(owner.id);
  $('#opPath').innerHTML=pathPreview(op,owner,ticket,caller.value,esc);
  const root=ticket.owner_paths[0];
  $('#opSource').innerHTML='<h3>Where '+esc(op.label.toLowerCase())+' belongs</h3><p>'+esc(op.current)+'</p><p>'+esc(op.move)+'</p>'+
   '<p><strong>Another consumer</strong> · '+esc(op.consumer)+'</p>'+
   more('Proposed files and clients','<p>Proposed folder under <code>'+esc(root)+'</code>. Use only the exports a consumer needs.</p>'+rows([
    ['src/',op.id+' owns validation and behavior. The package exports its types and direct function.'],
    ['adapters/','Supply the required data source or journal through a narrow interface. Use fixtures in tests.'],
    ['bindings/',op.bindings.cli+' and '+op.bindings.http+' call the same operation. '+(op.bindings.mcp?'Add '+op.bindings.mcp+' for approved callers. ':'')+'Keep the typed Node entry independent.'],
    [ticket.independent_releases.length?ticket.owner_paths[1]:'ui/',op.bindings.dashboard+' uses the owner’s public interface. Test it in Aiur and a standalone app.'],
    ['Settings and skill','Ship defaults and validation with the feature. Let '+owner.skill+' guide an agent to this operation. Configuration and skill discovery remain optional.'],
    ['tests/',op.checks]
   ],esc))+
   more('Source and current behavior',links(op.refs,esc));
 }
 name.onchange=()=>{history.replaceState(null,'','#design/operations/'+name.value);refresh()};
 caller.onchange=()=>{const {op,owner}=all.find(x=>x.op.id===name.value);$('#opPath').innerHTML=pathPreview(op,owner,tickets.get(owner.id),caller.value,esc)};
 refresh();
}
