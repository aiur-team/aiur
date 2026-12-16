// The artifact and the Request history remain authoritative. This site only displays the design brief.
export function dashboardSections(d,esc){
 const p=d.dashboardPolicy.review,t=d.dashboardPolicy.designTicket;
 const dl=items=>'<dl class="ifRows">'+items.map(([title,detail])=>'<div><dt>'+esc(title)+'</dt><dd>'+esc(detail)+'</dd></div>').join('')+'</dl>';
 const sources=refs=>'<details class="ifMore"><summary>Source evidence</summary><div class="wrap">'+refs.map(([title,url])=>'<a class="source" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(title)+'</a>').join('')+'</div></details>';
 const canvas='<a class="chosen" href="'+esc(p.canvas)+'" target="_blank" rel="noopener noreferrer">View dashboard design reference</a>';
 const card='<div class="ifDemo"><div class="mini">Draft review Request · '+t.id+'</div><h3>'+esc(t.prompt)+'</h3>'+
 '<p>'+esc(t.test)+'</p><div class="wrap">'+canvas+
 '<a class="source" href="#build-order/BO-23/usage">Try an epic</a><a class="source" href="#build-order/BO-23/feature-6">Try a feature</a></div>'+
 '<p class="mcScope">The review catalog illustrates the interaction using planning data. A live review needs the updated canvas revision and comparison evidence. No decision has been submitted.</p></div>';
 const brief='<div class="wrap">'+canvas+'<a class="source" href="#build-order/BO-48">Dashboard · BO-48</a></div>'+
 '<h3>What to update</h3><p>'+esc(t.evidence)+'</p>'+dl(t.scope)+card+
 '<h3>Acceptance</h3><p>'+esc(t.deliver)+'</p>'+sources(t.refs);
 const flow='<div class="wrap">'+canvas+'<a class="source" href="'+t.link+'">Design ticket · '+t.id+'</a></div>'+
 '<h3>Keep the canvas current</h3><p>'+esc(p.scope)+'</p><p>'+esc(p.baseline)+'</p>'+
 '<p class="mcScope">Last documented export · '+p.exported+' · '+p.snapshot+'. Verify the live version before editing.</p>'+
 '<h3>One review history</h3>'+dl(p.flow)+'<h3>What to reuse from OGM</h3><p>'+esc(p.precedent)+'</p>'+
 '<h3>Recovery checks</h3><p>'+esc(p.checks)+'</p>'+sources(p.refs);
 return [
  ['dashboard-review','Visual review','layout','Every dashboard change starts on the canvas',[p.rule,p.authority],[['Design to code','#design/workflows'],['Dashboard slots','#design/dashboard-slots']],['dashboard','request','artifact-bridge','group-triggers','attention-inbox'],flow],
  ['build-slices','Build Order slices','workflow',t.title,[t.id+' · '+t.status,t.why],[['Visual review','#design/dashboard-review'],['Graph ticket','#build-order/BO-40'],['Activity ticket','#build-order/BO-58'],['Request ticket','#build-order/BO-15'],['Docs ticket','#build-order/BO-56']],['group-build-order','build-activity-board','dashboard'],brief]
 ];
}
