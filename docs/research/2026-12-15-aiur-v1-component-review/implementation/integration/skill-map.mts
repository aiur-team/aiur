// A printable index, never delivered to an agent. All links work without local files.
import { anchor } from './skill-tree.mts'
import { type Skill, type Citation } from './skill-index.mts'

export const areas = {
  root:'Directory', plan:'Plan', run:'Orchestrate', ship:'Ship', usage:'Measure', connect:'Message', extend:'Integrate'
}
const accents = {root:'#8ad4ff',plan:'#ff9691',run:'#ffb37a',ship:'#f6da80',usage:'#80dfbe',connect:'#8cc6ff',extend:'#bdadff'}
const base = 'https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/'
const root = base + 'implementation/integration/'
const esc = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const mono = 'ui-monospace, SFMono-Regular, Consolas, Liberation Mono, monospace'
const link = (url:string, hint:string, contents:string) =>
  `<a href="${esc(url)}" target="_blank" rel="noopener" aria-label="${esc(hint)}"><title>${esc(hint)}</title>${contents}</a>`
const label = (x:number, y:number, value:string, style='', fill='#eaf2fa') =>
  `<text x="${x}" y="${y}" fill="${fill}" ${style}>${esc(value)}</text>`
const line = (d:string, color='#415068', width=1.5) =>
  `<path d="${d}" stroke="${color}" stroke-width="${width}" fill="none"/>`
const strip = (x:number,y:number,w:number,h:number,fill:string,r=7) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`
const chip = 'font-size="15" font-weight="600" text-anchor="middle"'
const muted = '#afc1d9'
const refs = [['V0','Aiur V0','#95caff'],['E','its-everdred','#71e0c0'],['M','Matt Pocock','#ffbf8c'],['OGM','Open Game Maker','#ceb6ff'],['A','Anthropic','#e2cf80']] as const
const forms = ['Outline','Procedure','Guide','File'] as const

function marker(status: Skill['status'], x:number, y:number) {
  if(status==='Outline') return `<circle cx="${x}" cy="${y}" r="5.5" stroke="#a7bbd5" fill="none" stroke-width="2.4"/>`
  if(status==='Procedure') return `<path d="M${x} ${y-8}l8 8-8 8-8-8z" fill="#65debb"/>`
  if(status==='Guide') return `<path d="M${x-8} ${y+6}l8-14 8 14z" fill="#ffbf8c"/>`
  return strip(x-6,y-6,12,12,'#caafff',2)
}

function sources(citations:Citation[], target:string, y:number) {
  let out=''
  for(const [i,[key,,color]] of refs.entries()) {
    const group=citations.filter(c=>c.kind===key)
    if(!group.length) continue
    const x=696+i*32+(i===4?11:0)
    out+=link(group.length===1?group[0].url:target,group.map(c=>c.name).join(', '),
      strip(x,y-12,key==='OGM'?41:30,24,'#202e43')+label(x+(key==='OGM'?20.5:15),y+5,key,chip,color))
  }
  return out
}

export function skillMap(rows:Skill[], byId:Map<string,Skill>) {
  const width=2724, height=2230, left=36, step=892, panel=868
  const top=301, body=1862
  const art:string[]=[
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Inter, Helvetica, Arial, sans-serif" font-size="18" role="group" aria-labelledby="title desc">`,
    '<title id="title">Aiur V1 skill hierarchy</title>',
    '<desc id="desc">Choose a command to inspect its outline and citations. Numbers point to other actions, only when needed. External sources are reading material for authors.</desc>',
    '<style>a:hover text,a:focus text{fill:#fff;text-decoration:underline}a:focus{outline:2px solid #88ceff}text{font-variant-numeric:tabular-nums}</style>',
    strip(0,0,width,height,'#0d1420',0),
    label(left,55,'AIUR    /    V1 DESIGN LIBRARY','font-size="19" letter-spacing="3" font-weight="600"','#8fc9ff'),
    label(left,122,'Skill hierarchy','font-size="53" font-weight="700"'),
    label(left,166,'Start at /aiur or go straight to one action. Follow a number only for a missing answer.','font-size="22"',muted)
  ]
  const count=(key:Skill['status'])=>rows.filter(s=>s.status===key).length
  const overview=[['entries', rows.length],['shared rules',new Set(rows.flatMap(s=>s.rule?[s.rule]:[])).size],['conditional links',rows.flatMap(s=>s.when??[]).length]]
  overview.forEach(([tag,value],i)=>{
    const x=1090+268*i
    art.push(label(x,89,String(value),'font-size="42" font-weight="650"'),label(x,125,String(tag),'font-size="22"',muted))
  })
  art.push(label(2015,54,'WRITING STATUS','letter-spacing="2" font-weight="600"',muted),
    label(1880,130,'SOURCE MATERIAL','letter-spacing="2" font-weight="600"',muted))
  forms.forEach((key,i)=>{
    const x=2023+[0,171,361,508][i]
    art.push(marker(key,x,87),label(x+16,94,count(key)+' '+key+'s','font-size="20"'))
  })
  refs.forEach(([key,title,color],i)=>{
    const x=1880+[0,130,302,466,687][i]
    art.push(label(x,170,key,'font-weight="700"',color),label(x+[34,24,27,51,24][i],170,title,'font-size="18"',muted))
  })

  function targets(s:Skill, x:number, y:number) {
    if ((s.when?.length ?? 0) > 7) throw new Error('Reflow the references for ' + s.name)
    return (s.when??[]).map(([cue,id],i)=>{
      const peer=byId.get(id)!
      const cx=x+28*i
      return link(root+'SKILL-STATUS.md#'+anchor(peer.name),cue+' → '+peer.name,
        label(cx,y+5,peer.number,chip,'#9bcfff'))
    }).join('')
  }
  const [directory, donate]=rows.filter(r=>r.area==='root')
  art.push('<g id="entry-'+directory.number+'">',strip(left,202,width-2*left,63,'#19293e',10),
    marker(directory.status,left+27,234),
    link(root+'SKILL-STATUS.md#aiur','Choose a guide or answer directly',
      label(82,241,'01    /aiur','font-family="'+mono+'" font-size="22" font-weight="700"')),
    label(302,241,directory.task,'font-size="20"',muted),
    link(base+'studies/skills.md#rule-discovery','Shared discovery rule',label(836,240,'discovery','','#8fd9e3')),
    label(1030,240,'If needed','',muted),targets(directory,1147,234),
    '<g transform="translate(592 0)">'+sources(directory.citations,root+'SKILL-STATUS.md#aiur',234)+'</g></g>',
    '<g id="entry-'+donate.number+'">',line('M1465 216V252'),marker(donate.status,1492,234),
    link(root+'SKILL-STATUS.md#'+anchor(donate.name),donate.task,
      label(1512,241,donate.number+'  '+donate.name,'font-family="'+mono+'" font-size="20" font-weight="700"')),
    label(1732,241,donate.task,'font-size="18"',muted),
    label(2175,240,'If needed','',muted),targets(donate,2280,234),
    link(new URL(donate.guide,root).href,'Read the donor guide',
      label(2648,241,'Donor guide  →','font-size="20" text-anchor="end" font-weight="600"','#9bcfff')),'</g>')
  const columns = [['plan','usage'],['run','connect'],['ship','extend']] as const
  const header=100, gap=24
  for (const [col,pair] of columns.entries()){
    const x=left+step*col
    const blocks=pair.map(key=>{
      const families=Map.groupBy(rows.filter(s=>s.area===key),r=>r.family)
      const slices=[...families].map(([family,members])=>({
        family,members,head:members.find(m=>m.name===family),children:members.filter(m=>m.name!==family)
      }))
      const slots=slices.reduce((n,f)=>n+1+f.children.length,0)
      return {key,slices,slots}
    })
    const n=blocks[0].slots+blocks[1].slots
    const rowH=(body-gap-2*header)/n
    let y=top
    art.push(line('M'+(x+34)+' 265V'+top,'#4e6989',2))
    for(const {key,slices,slots} of blocks){
      const tint=accents[key],h=header+slots*rowH
      const total=slices.reduce((n,s)=>n+s.members.length,0)
      art.push(`<g transform="translate(${x} ${Math.round(y)})">`,
        strip(0,0,panel,h,'#131e2e',16),strip(17,17,6,32,tint,3),
        label(39,43,areas[key],'font-size="27" font-weight="650"',tint),
        label(panel-19,41,total+' entries','font-size="18" text-anchor="end"',muted))
      for (const [x,name] of [[19,'NO.'],[89,'COMMAND  /  ACTION'],[346,'SHARED RULE'],[500,'IF NEEDED'],[696,'SOURCES']] as const)
        art.push(label(x,79,name,'font-size="14" font-weight="600" letter-spacing="1.25"',muted))
      let slot=0
      function draw(s:Skill|undefined, name:string, sub=false) {
        const cy=Math.round(91+(slot+.5)*rowH)
        slot++
        if (!sub) art.push(line('M15 '+Math.round(cy-rowH/2)+'h838','#28384d',1))
        const nameLabel=label(sub?117:87,cy+6,name,'font-family="'+mono+'" font-size="18" font-weight="'+(sub?'400':'600')+'"',sub?'#e2eafa':tint)
        if (!s) {art.push(nameLabel); return}
        const target=root+'SKILL-STATUS.md#'+anchor(s.name)
        const held=s.id==='BO-70'||s.id==='BO-71'
        art.push(`<g id="entry-${s.number}">`,label(36,cy+6,s.number,chip,muted),
          marker(s.status,67,cy),link(target,s.name+' — '+s.status+'. '+s.task,nameLabel))
        if (held) art.push(label(204,cy+5,'ON HOLD','font-weight="600" font-size="13" letter-spacing="1.4"','#ffbf8c'))
        if (s.rule) art.push(link(base+'studies/skills.md#rule-'+s.rule,'Shared rule for '+s.name,label(346,cy+6,s.rule,'font-size="17"','#bad4e8')))
        art.push(targets(s,512,cy),sources(s.citations,target,cy),'</g>')
      }
      for(const {family,head,children} of slices) {
        draw(head,family)
        for(const [i,s] of children.entries()) {
          const cy=Math.round(91+(slot+.5)*rowH)
          art.push(line('M94 '+Math.round(cy-rowH+(i?0:13))+'V'+cy+'h13','#49637f'))
          draw(s,s.name.includes(' ')?s.name.split(' ')[1]:s.name,true)
        }
      }
      art.push('</g>')
      y+=h+gap
    }
  }
  art.push(label(39,2204,'Numbers link to related actions. Open a command to see when each applies. External sources inform the design. Nothing here installs a skill.','font-size="19"',muted),
    label(width-38,2204,'AIUR V1     /     SKILL DIRECTORY','text-anchor="end" font-size="16" letter-spacing="2"',muted),'</svg>')
  return art.join('\n').replace(/\n(?!<g |<\/svg>)/g,'')+'\n'
}
