// Home, the review catalog and the agent index share these short, self-contained prompts.
export const invocation=x=>x.trial?.action?x.skill.split(' ')[0]+' '+x.trial.action:x.skill;
// Old spellings are search terms. Only the current route is a proposed invocation.
export function skillAliases(x){
 const names=(x.searchAliases||[]).flatMap(name=>x.trial?.action&&!name.includes(' ')?[name,name+' '+x.trial.action]:[name]);
 if(x.legacySkill)names.push(x.legacySkill);
 return [...new Set(names)];
}
export function tryPrompt(x,recipe){
 return recipe?.trial||x.trial.goal;
}
export function skillRoute(x){
 const command=invocation(x),[entry,action]=command.split(' ');
 const aliases=skillAliases(x);
 return {entry,action:action||null,command,...(aliases.length?{search_aliases:aliases}:{}),procedure:'components/'+x.id+'/guide.md',...(x.trial.reference?{reference:x.trial.reference}:{}),...(x.legacySkill?{previous:x.legacySkill,reason:x.routeReason}:{})};
}

// Resolve older links and local review keys without duplicating public components.
const renamed=new Map([
 ['login-profiles','group-providers'],['model-registry','group-providers'],
 ['group-commands','request'],['command-requests','request-service'],
 ['command-widget','request-widget'],['ogm-commands','ogm-request']
]);
export const currentId=id=>renamed.get(id)??id;
export function currentHash(hash){
 return hash.split('/').map(id=>id==='commands-change'?'request-change':
  id.startsWith('audit-')?'audit-'+currentId(id.slice(6)):currentId(id)).join('/');
}
export function migrateReviewKeys(prefs){
 for(const [from,to] of renamed){
  const existing=prefs.reviews[from];
  if(!existing)continue;
  const saved=prefs.reviews[to];
  if(!saved)prefs.reviews[to]=existing;
  else if(saved.note!==existing.note||saved.state!==existing.state)
   saved.note=[saved.note,('Earlier review · '+existing.state+' '+existing.note).trim()].filter(Boolean).join('\n');
  delete prefs.reviews[from];
 }
 prefs.saved=[...new Set(prefs.saved.map(currentId))];
}
