// Optional single-file companion. Bundle exactly the observed fixture modules.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { read, bytes, sha, control, player, home } from './shared.mjs'

const out=process.argv[2]
const {host,commit,modules}=read(join(out,'agreement.json'))
assert.equal(host,sha(JSON.stringify(['flight.html','input.mjs'].map(name=>sha(bytes(name))))))
const sources={}
const identities=[control,player].map(name=>{
  const root=join(home,'installed','new','node_modules',name)
  assert.equal(read(join(root,'source.json')).commit,commit)
  sources[name]='data:text/javascript;base64,'+bytes(join(root,'index.mjs')).toString('base64')
  return [name,...['index.mjs','package.json','source.json'].map(file=>[file,sha(bytes(join(root,file)))])]
})
assert.equal(modules,'sha512:'+sha(JSON.stringify(identities)))

const tools=`<section class="test">
  <label for="scenario">Try a different input handler</label>
  <div>
    <select id="scenario">
      <option value="events">Separate movement and focus</option>
      <option value="combined">Release on each move</option>
      <option value="forget">Count the same frame twice</option>
      <option value="skip-blur">Ignore focus loss</option>
    </select>
    <button id="again">Reset</button>
  </div>
  <p id="tip"></p>
</section>`
const css=`
.test{margin-top:1.15rem;padding-top:1rem;border-top:1px solid #263751}
.test label{font-size:.93rem;font-weight:600}
.test div{display:flex;align-items:center;gap:10px;margin-top:10px}
.test p{font-size:.92rem;display:block;line-height:1.4;margin:.85rem 0 0}
select{font:inherit;min-width:0;max-width:100%;flex:1;color:#e7efff;background:#111e36;border:1px solid #435776;border-radius:8px;padding:.7rem .6rem;}
#again{flex:0 0 auto;padding:.77rem 1rem}
@media(max-width:510px){.test div{display:grid;grid-template-columns:1fr auto} .test div select{width:100%} main{padding:16px}}
@media(max-height:480px) and (min-width:610px){.test{grid-column:1/-1;margin-top:.35rem}}
`
const choice=`
const picker=byId('scenario')
picker.value=['events','combined','forget','skip-blur'].includes(mode)?mode:'events'
byId('route').textContent='LOCAL FIXTURE'
byId('tip').textContent={
 events:'Try Fire, Move, Move, then Pause. The ship should reach position 6. The beam should stay on until Pause.',
 combined:'The beam disappears on the first move. Checking only after Pause misses this failure.',
 forget:'Two moves take the ship from position 4 to 8. Each frame counted twice.',
 'skip-blur':'Move focus to Pause after firing. The beam stays on even though it should stop.'
}[picker.value]
picker.addEventListener('change',()=>{
 const link=new URL(location.href)
 link.searchParams.set('mode',picker.value)
 location.assign(link.href)
})
byId('again').addEventListener('click',()=>location.reload())
`
const doc=bytes('flight.html').toString('utf8')
  .replace(/<script type="importmap">.*?<\/script>/,'<script type="importmap">'+JSON.stringify({imports:sources})+'</script>')
  .replace('</style>',css+'</style>')
  .replace('</main>',tools+'</main>')
  .replace('<script type="module" src="/input.mjs"></script>','<script type="module">'+bytes('input.mjs').toString('utf8')+choice+'</script>')
writeFileSync(join(out,'Flight-check.html'),doc,{flag:'wx'})
