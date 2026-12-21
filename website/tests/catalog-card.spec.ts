import { expect, test } from '@playwright/test'
import { groups, readMore, tools as icons } from './support/groups'
import { ratings } from './support/ratings'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('card controls wrap through filtered results, update the map and restore focus', async ({ page }) => {
  await page.goto('/?category=ship#components')
  const cards = page.locator('#results .mapChip:not([data-muted])')
  await expect(cards).toHaveCount(6)
  const ids = await cards.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-entry')!))
  expect(ids).toHaveLength(6)
  const chip = (id: string) => cards.and(page.locator(`[data-entry="${id}"]`))
  const previous = page.getByRole('button', {name:'Previous component'})
  const next = page.getByRole('button', {name:'Next component'})
  await chip(ids[0]).click()
  await previous.click()
  await expect(page.locator('.stepCount')).toHaveText(ids.length + ' / ' + ids.length)
  await expect(page.locator('.mapNode[aria-current=true]')).toHaveAttribute('data-id', ids.at(-1)!)
  await expect(page.locator('#finder .unitDocs')).toHaveAttribute('href', readMore(ids.at(-1)!))
  await expect(page.locator('.outgoing')).toHaveCount(0)
  await next.click()
  await expect(next).toBeFocused()
  await next.press('ArrowRight')
  await expect(page.locator('.mapNode[aria-current=true]')).toHaveAttribute('data-id', ids[1])
  await expect(page).toHaveURL('/?category=ship#component/' + ids[1])
  await page.keyboard.press('Escape')
  await expect(chip(ids[1])).toBeFocused()
  await expect(page).toHaveURL('/?category=ship#components')
})

test('quick reversals finish on one card and leave the pager still', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.setViewportSize({width:390,height:844})
  await page.goto('/#component/group-runner')
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('#componentName')).toHaveText('Runner')
  const result = await page.locator('#finder').evaluate(panel => {
    const next = panel.querySelector<HTMLButtonElement>('[data-step="1"]')!
    const prev = panel.querySelector<HTMLButtonElement>('[data-step="-1"]')!
    const start = next.getBoundingClientRect()
    const slide = () => panel.querySelector('#about')!.getAnimations()
      .map(animation => (animation.effect as KeyframeEffect).getKeyframes()[0].transform)
    next.click()
    const forward = slide()
    prev.click()
    const back = slide()
    const end = next.getBoundingClientRect()
    return {forward, back, movement:Math.hypot(start.x-end.x,start.y-end.y), copies:panel.querySelectorAll('#componentName').length}
  })
  expect(result.movement).toBeLessThan(1)
  expect(result.copies).toBe(1)
  expect(result.forward[0]).toMatch(/translateX\(\d/)
  expect(result.back[0]).toMatch(/translateX\(-/)
  await expect(page.locator('.outgoing')).toHaveCount(0)
  await expect(page.locator('#componentName')).toHaveText('Runner')
  await expect(page.locator('#mapName')).toHaveText('Runner')
})

test('the selected component opens a glass card and flow diagram below the compact stack', async ({ page })=>{
  await page.goto('/#component/event-journal')
  const card = page.getByRole('article',{name:'Events'})
  await expect(card).toBeInViewport()
  await expect(card).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(card.getByRole('button',{name:'Close component'})).toBeFocused()
  const effect=await card.evaluate(el=>{
    const style=getComputedStyle(el)
    const rim=getComputedStyle(el,'::before')
    const backdrop=document.querySelector('#drift')!
    return {covers:backdrop.getBoundingClientRect().bottom >= el.getBoundingClientRect().bottom-1,
      blur:style.backdropFilter,edge:parseFloat(style.borderRadius),image:style.backgroundImage,fill:style.backgroundColor,
      border:style.borderWidth,shadow:style.boxShadow,
      rim:rim.backgroundImage.includes('linear-gradient')&&rim.padding==='1px'&&rim.pointerEvents==='none'&&rim.maskComposite.startsWith('exclude')}
  })
  expect(effect.covers).toBe(true)
  expect(effect.blur).toContain('blur(')
  expect(effect.edge).toBeGreaterThan(10)
  expect(effect.image).toBe('none')
  expect(effect.shadow).toBe('none')
  expect(effect.border).toBe('0px')
  expect(effect.rim).toBe(true)
  expect(parseFloat(effect.fill.split(',')[3])).toBeLessThan(.35)
  await expect(card.getByRole('list',{name:'Features'}).getByRole('listitem')).toHaveText([
    'Subscribe by topic','Choose what to keep','Replay missed events'
  ])
  const diagram=card.getByRole('img',{name:/Build update.*Message Bus.*Saved events.*Dashboard.*Terminal/})
  await expect(diagram).toBeVisible()
  await expect(diagram.locator('.flowSignal,.flowRecipient,.flowWire.up')).toHaveCount(0)
  await expect(card.locator('code')).toHaveText(['/aiur-events bus','read'])
  await expect(card.locator('.unitCommands dt')).toHaveText(['Skill','Library'])
  await expect(card).not.toContainText('Proposed skill')
  await expect(page.locator('#mapBody.hasCard #results #stackMap')).toBeVisible()
  await expect(page.locator('.mapHeading .guideLink')).toBeVisible()
  const docs = card.getByRole('link',{name:'Read more'})
  await expect(docs).toHaveAttribute('href','/docs/components/event-journal')
  await expect(card.locator('a:not([href^="#"])')).toHaveCount(1)
  for(const width of [1440,1280,1024,820,390,320]){
    await page.setViewportSize({width,height:850})
    const positions=await card.evaluate(el=>{
      const box=el.getBoundingClientRect()
      const left=el.querySelector('.unitFeatures')!.getBoundingClientRect()
      const right=el.querySelector('.componentGraphic')!.getBoundingClientRect()
      const commands=el.querySelector('.unitCommands')!.getBoundingClientRect()
      const link=el.querySelector('.unitDocs')!.getBoundingClientRect()
      const map=document.querySelector('#mapStage')!.getBoundingClientRect()
      const stack=document.querySelector('#stackMap')!.getBoundingClientRect()
      const row=document.querySelector('#mapBody')!.getBoundingClientRect()
      const edges=Array.from(el.querySelectorAll('.edgeList>div'))
      const [outgoing,incoming]=edges.map(node=>node.getBoundingClientRect())
      const labelsAbove=edges.every(group=>
        group.querySelector('dt')!.getBoundingClientRect().bottom<=group.querySelector('a')!.getBoundingClientRect().top)
      return {fits:el.scrollWidth<=el.clientWidth+1&&box.width<=innerWidth,
        docs:link.top>=right.bottom&&Math.abs(link.right-el.querySelector('#about')!.getBoundingClientRect().right)<1&&box.bottom-link.bottom<28,
        footer:(!outgoing||Math.abs(outgoing.left-commands.left)<1)&&edges.every(group=>{
          const r=group.getBoundingClientRect()
          return r.top>=commands.bottom&&(link.left>r.right||link.top>=r.bottom)
        }),
        edges:labelsAbove&&(!incoming||(outgoing.right<incoming.left&&Math.abs(outgoing.top-incoming.top)<1)),
        above:stack.bottom<=box.top&&stack.left>=box.left-1&&stack.right<=box.right+1,
        sideBySide:map.right<box.left&&map.bottom>stack.top&&map.top<box.bottom,
        share:box.width/row.width,
        layout:right.left>=left.right?'beside':right.top>=left.bottom&&right.bottom<=commands.top?'below':'overlapping'}
    })
    expect(positions).toMatchObject({fits:true,docs:true,footer:true,edges:true,above:true,sideBySide:width>800,layout:width>=1280?'beside':'below'})
    if(width>=1024)expect(positions.share).toBeGreaterThan(.5)
    if(width<800)expect(positions.share).toBeCloseTo(1)
  }
})

test('Donate and all 76 tool links lead to 45 compact cards with the right diagrams, providers and guides',async({page})=>{
  const {components,categories}:typeof import('../public/directory.json')=await (await page.request.get('/directory.json')).json()
  expect(components).toHaveLength(76)
  const tools = new Map(components.map(c => [c.id,c]))
  const cards = groups.map(({members,name,summary,features,diagram,capability})=>{
    const ids=capability?[capability.id]:members
    const lead=tools.get(ids[0])
    const {category,label}=ratings.find(r=>r.id===ids[0])!
    const providers=members.flatMap(id=>tools.get(id)!.providers??[])
    return {
      family:categories.find(c=>c.id===category)!.title,label,
      name,summary:summary||lead!.summary,features:features??lead!.features,diagram:diagram??lead!.diagram,
      links:ids.map(id=>({id,href:readMore(id)})),providers
    }
  })
  expect(cards.flatMap(c=>c.links.map(l=>l.id)).sort()).toEqual([...tools.keys(),'donate'].sort())
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:850})
    await page.goto('/#components')
    await expect(page.locator('#results [data-entry]')).toHaveCount(45)
    const errors=await page.evaluate(async rows=>{
      await document.fonts.ready
      const errors:string[]=[]
      const card=document.querySelector('#finder')!
      const body=card.querySelector('#about')!
      const inner=(selector:string)=>body.querySelector(selector)!.getBoundingClientRect()
      const positions=new Set<number>()
      const paths=[...document.querySelectorAll<SVGPathElement>('#mapLinks path')].map(p=>p.dataset)
      const owners=new Map(rows.flatMap(row=>row.links.map(l=>['#component/'+l.id,row] as const)))
      const colors=new Map<string,string>()
      for(const {name,family,label,summary,features,diagram:d,links,providers} of rows){
        const id=links[0].id
        document.querySelector<HTMLElement>(`#results [data-entry="${id}"]`)!.click()
        const graphic=card.querySelector('.componentGraphic[role=img]')
        if(!graphic||card.querySelector('h2')?.textContent!==name){errors.push(id+' missing card or diagram');continue}
        if(body.querySelector('.toolPicker, details, summary, select, [role=combobox], [aria-haspopup]'))
          errors.push(id+' unexpected dropdown')
        if(body.querySelector('.family')?.textContent!==family||body.querySelector('.levelName')?.textContent?.trim()!==label)
          errors.push(id+' wrong category or determinism')
        // Compare both directions to the circle. Any member can link to its group.
        const outgoing=id==='donate'?'Planned connections':'Dependencies'
        for(const [direction,title] of [['out',outgoing],['in','Dependents']]){
          const expected=paths.filter(p=>(direction==='out'?p.from:p.to)===id)
            .map(p=>direction==='out'?p.to:p.from).sort()
          const section=body.querySelector(`[data-direction="${direction}"]`)
          if(!expected.length&&!section)continue
          if(section?.querySelector('dt')?.textContent!==title)errors.push(id+' missing '+title)
          const peers=[...section?.querySelectorAll('a')??[]]
          const actual=peers.map(peer=>{
            const group=owners.get(peer.getAttribute('href')!)
            const bounds=peer.getBoundingClientRect()
            const panel=body.getBoundingClientRect()
            if(!peer.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||!bounds.width||!bounds.height||
               bounds.top<panel.top-1||bounds.bottom>panel.bottom+1||peer.textContent!==group?.name)
              errors.push(id+' hidden or mislabeled '+peer.textContent)
            const family=peer.dataset.family!,color=getComputedStyle(peer).backgroundColor
            if(colors.has(family)&&colors.get(family)!==color)errors.push(id+' inconsistent '+family+' color')
            colors.set(family,color)
            return group?.links[0].id
          }).sort()
          if(!expected.length||actual.length!==expected.length||actual.some((peer,i)=>peer!==expected[i]))
            errors.push(id+' '+title+' links disagree with the map')
        }
        const terms = [...body.querySelectorAll('.edgeList dt')].map(term => term.getBoundingClientRect())
        if (terms.length === 2 && terms[0].bottom > terms[1].top && terms[0].right >= terms[1].left)
          errors.push(id + ' overlapping relationship headings')
        const routes=card.querySelector('.providerList[aria-label="Planned providers"]')
        if(!!routes!==!!providers.length)errors.push(id+' provider visibility')
        const tags=[...routes?.querySelectorAll('.providerTag')??[]]
        if(tags.length!==new Set(providers.map(p=>p.mark)).size)errors.push(id+' provider count')
        for(const provider of providers){
          const tag=tags.find(t=>t.textContent===provider.name)
          if(!tag?.querySelector('svg path[d]')||!tag.getAttribute('title')?.includes(provider.use)||
            tag.scrollWidth>tag.clientWidth+1)errors.push(id+' provider '+provider.name)
        }
        const items=[...card.querySelectorAll('.unitFeatures ul[aria-labelledby="cardFeatures"] li')]
        if(card.querySelector('.unitIntro p')?.textContent!==summary||items.length!==features.length||
          items.length<3||items.length>4||items.some((li,i)=>li.textContent!==features[i]))errors.push(id+' summary or features')
        const bounds=graphic.getBoundingClientRect()
        const alt=graphic.getAttribute('aria-label')||''
        const check=(selector:string,labels:string[])=>{
          const nodes=[...graphic.querySelectorAll(selector)]
          if(nodes.length!==labels.length)errors.push(id+' count '+selector)
          nodes.forEach((node,i)=>{
            const label=node.querySelector('span')
            if(!label||label.textContent!==labels[i]||!node.querySelector('svg path[d]')||
              !alt.includes(labels[i])){errors.push(id+' label '+selector);return}
            const r=label.getBoundingClientRect()
            if(!r.width||!r.height||r.left<bounds.left-1||r.right>bounds.right+1||
              r.top<bounds.top-1||r.bottom>bounds.bottom+1||label.scrollWidth>label.clientWidth+1)
              errors.push(id+' clipped '+labels[i])
          })
        }
        check('.flowInput',[d.input[1]])
        check('.flowUnit',[d.center])
        check('.flowWork',d.work?[d.work[1]]:[])
        check('.flowSignal',d.signal?[d.signal[1]]:[])
        check('.flowRecipient',d.recipient?[d.recipient[1]]:[])
        check('.flowOutputs li',d.outputs.map(pair=>pair[1]))
        if(!!d.signal!==!!d.recipient||!!graphic.querySelector('.flowWire.up')!==!!d.signal||
          graphic.querySelectorAll('.flowWire.finish .tip').length!==d.outputs.length)errors.push(id+' arrows')
        if(card.scrollWidth>card.clientWidth+1||card.clientWidth>innerWidth)errors.push(id+' overflow')

        // Cards can grow with content. Check unused space between rows instead of imposing one height.
        const blocks=['.unitIntro','.componentGraphic','.unitAccess','.unitBottom'].map(inner).sort((a,b)=>a.top-b.top)
        const line=parseFloat(getComputedStyle(body).fontSize)
        let bottom=body.getBoundingClientRect().top
        for(const block of blocks) {
          if(block.top-bottom>2*line+1)errors.push(id+' extra space before row '+Math.round(block.top-bottom))
          bottom=Math.max(bottom,block.bottom)
        }
        if(body.getBoundingClientRect().bottom-bottom>line)errors.push(id+' empty footer')
        const pager=card.querySelector('.cardSteps')!.getBoundingClientRect()
        positions.add(Math.round(pager.top-card.getBoundingClientRect().top))
        const initial=body.textContent
        for(const link of links){
          if(link.id!==id){
            await new Promise<void>(resolve=>{
              window.addEventListener('hashchange',()=>resolve(),{once:true})
              location.hash='#component/'+link.id
            })
          }
          if(body.textContent!==initial||card.querySelector('.unitDocs')?.getAttribute('href')!==link.href||
             document.querySelector('#stackMap [aria-expanded=true]')?.getAttribute('data-entry')!==id||
             document.querySelector('.mapNode[aria-current=true]')?.getAttribute('data-id')!==id)
            errors.push(link.id+' changed group or lost guide')
        }
      }
      if(positions.size!==1)errors.push('The pager moved '+[...positions])
      if(colors.size<2||new Set(colors.values()).size!==colors.size)errors.push('Connections lost category colors')
      return errors
    },cards)
    expect(errors,`Card checks at ${width}px`).toEqual([])
  }
})

test('Models keeps advanced account and transfer commands in the guide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?category=usage&level=4#components')
  const tile = page.locator('#results [data-entry="group-providers"]')
  await expect(tile).toHaveAccessibleName('Models')
  await tile.click()
  await expect(page.locator('.mapNode[data-id="group-providers"]')).toHaveAttribute('aria-current', 'true')
  const card = page.getByRole('article', { name: 'Models' })
  const commands = card.locator('.unitCommands')
  await expect(commands.locator('dt')).toHaveText(['Skill', 'CLI', 'Library'])
  await expect(card.locator('code')).toHaveText(['/aiur-usage choose', 'aiur provider choose', 'classifyRoute'])
  await expect(page.locator('#mapLegend [aria-pressed=true]')).toHaveAttribute('data-legend','usage')
  await expect(page.locator('#stackMap [aria-expanded=true]')).toHaveAttribute('data-entry','group-providers')
  await expect(page.locator('#results [data-entry]:not([data-muted])')).toHaveCount(3)
  await expect(page.locator('.stepCount')).toHaveText('1 / 3')
  await expect(page.getByRole('button', {name:'Next component'})).toHaveAttribute('title', 'Next — Donate')
  await card.getByRole('link', { name: 'Read more' }).click()
  await expect(page).toHaveURL(/\/docs\/components\/group-providers$/)
  await expect(page.locator('#brief-title')).toHaveText('Model Registry')
  const guide = page.getByRole('article', { name: 'Model Registry' })
  await guide.locator('summary#proposed-skill').click()
  await expect(guide.locator('.account-skills dt code')).toHaveText(['/aiur-login', '/setup-switch-login', '/new', '/switch-login'])
  await expect(guide.locator('.optional-skills code')).toHaveText(['/artifact-bridge', '/artifact-sync'])
})

test('Donate opens directly and keeps the standalone helper separate from planned integrations', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/?category=usage&level=4#component/donate')
  const card = page.getByRole('article', { name: 'Donate' })
  await expect(card.locator('.unitCommands dt')).toHaveText(['CLI'])
  await expect(card.locator('code')).toHaveText(['node components/donate/donate.mjs list'])
  await expect(card.locator('.edgeList dt')).toHaveText(['Planned connections'])
  await expect(card.locator('.edgeList a')).toHaveText(['Budget', 'Runner', 'Usage'])
  await expect(card.getByRole('link', { name: 'Help build Aiur' })).toHaveAttribute('href', '/donate/')
  await expect(card.getByRole('link', { name: 'Read more' })).toHaveAttribute('href', '/docs/?group=donate#component-detail')
  await expect(page.locator('.stepCount')).toHaveText('2 / 3')
  await page.getByRole('button', { name: 'Next component' }).click()
  await expect(page.locator('#componentName')).toHaveText('Experiments')
  await expect(page.locator('#about [href="/donate/"]')).toHaveCount(0)
})

test('account bookmarks restore a selected card and its compatible filters', async ({ page }) => {
  await page.goto('/?category=run&level=4#component/login-profiles')
  await expect(page).toHaveURL('/?level=4#component/group-providers')
  await expect(page.locator('#componentName')).toHaveText('Models')
  await expect(page.locator('.stepCount')).toHaveText(/^[1-9]\d* \/ \d+$/)
  await page.keyboard.press('Escape')
  await expect(page.locator('#results [data-entry="group-providers"]')).toBeFocused()
  for (const url of ['/#component/model-registry', '/?try=login-profiles#example']) {
    await page.goto(url)
    await expect(page).toHaveURL('/#component/group-providers')
    await expect(page.locator('#componentName')).toHaveText('Models')
  }
})

test('skill and CLI have separate captions with no redundant interface list',async({page})=>{
  await page.goto('/#component/run-snapshots')
  await expect(page.locator('#componentName')).toHaveText('History')
  await expect(page.locator('#about .unitDocs')).toHaveAttribute('href', '/docs/components/run-snapshots')
  const card=page.locator('#finder')
  const commands=card.locator('.unitCommands')
  await expect(commands.locator('dt')).toHaveText(['Skill','CLI'])
  await expect(commands.locator('code')).toHaveText(['/aiur-monitor telemetry','aiur telemetry import'])
  await expect(commands.locator('svg')).toHaveCount(0)
  await expect(card.getByLabel('Interfaces')).toHaveCount(0)
  for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:810})
    const columns=await commands.locator('div').evaluateAll(groups=>groups.map(group=>{
      const label=group.querySelector('dt')!.getBoundingClientRect()
      const code=group.querySelector('code')!.getBoundingClientRect()
      return {above:label.bottom<=code.top,left:code.left,right:code.right,top:label.top,bottom:code.bottom}
    }))
    expect(columns.every(c=>c.above)).toBe(true)
    if(width>=1280) expect(columns[0].right).toBeLessThan(columns[1].left)
    else expect(columns[0].right<columns[1].left || columns[0].bottom<columns[1].top).toBe(true)
  }
  await page.locator('.mapNode[data-id=configuration-optimizer] circle').click()
  const heading=await card.getByRole('heading',{level:2}).boundingBox()
  const close=await card.getByRole('button',{name:'Close component'}).boundingBox()
  // The one-word heading and the controls can share a row on phones.
  const pager=await card.getByRole('group',{name:'Browse components'}).boundingBox()
  expect(pager!.x+pager!.width).toBeLessThan(close!.x)
  expect(heading!.x + heading!.width).toBeLessThan(pager!.x)
})

test('library functions have values and other interfaces are named pills',async({page})=>{
  await page.goto('/#component/group-intake')
  const card=page.locator('#finder')
  await expect(card.locator('.unitCommands dt')).toHaveText(['Skill','Library'])
  await expect(card.locator('code')).toHaveText(['/aiur-work-intake','validateProposal'])
  await expect(card.getByLabel('Interfaces')).toHaveCount(0)
  await page.locator('.mapNode[data-id=group-chat] circle').click()
  const interfaces=card.getByLabel('Interfaces')
  // Overriding a description list's role orphans its terms and definitions.
  await expect(interfaces).toHaveJSProperty('tagName','DL')
  await expect(interfaces).not.toHaveAttribute('role', /.+/)
  await expect(interfaces.getByRole('term')).toHaveText('Interfaces')
  await expect(interfaces.locator('dd span')).toHaveText(['Khala','Embed','Dashboard','Widget'])
  await expect(card.locator('dt svg')).toHaveCount(0)
  await expect(interfaces.locator('dd span').first()).toHaveCSS('background-color',/^(?!rgba\(0, 0, 0, 0\))/)
  await expect(card.locator('.unitCommands dt')).toHaveText(['Skill'])
})

test('narrow cards wrap whole commands before splitting function names',async({page})=>{
  await page.goto('/#component/group-usage')
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:830})
    const fields=page.locator('.unitCommands code')
    await expect(fields).toHaveText(['/aiur-usage ticket','aiur ticket-usage <id> --json','priceUsage','projectExhaustion'])
    expect(await fields.evaluateAll(items=>items.filter(el=>{
      const range=document.createRange()
      range.selectNodeContents(el)
      return range.getClientRects().length>1
    }).map(el=>el.textContent))).toEqual([])
  }
})

test('categories follow the circle and five violet steps gain contrast toward Code',async({page})=>{
  await page.goto('/#components')
  const scale=page.locator('.mapScale button')
  await expect(scale).toHaveCount(5)
  // Check hue ranges, so a palette refinement can keep the same visual meaning.
  const rgb=(s:string)=>s.match(/\d+/g)!.slice(0,3).map(Number)
  const hue=([r,g,b]:number[])=>{
    const high=Math.max(r,g,b),span=high-Math.min(r,g,b)
    const sector=high===r?(g-b)/span:high===g?2+(b-r)/span:4+(r-g)/span
    return (sector*60+360)%360
  }
  const luminance=(color:number[])=>{
    const [r,g,b]=color.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
    return .2126*r+.7152*g+.0722*b
  }
  for (const theme of ['dark','light']) {
    await page.evaluate(t=>{document.documentElement.dataset.theme=t},theme)
    const band=rgb(await page.locator('#components').evaluate(el=>getComputedStyle(el).backgroundColor))
    const contrast=(color:number[])=>{
      const a=luminance(color)+.05,b=luminance(band)+.05
      return Math.max(a,b)/Math.min(a,b)
    }
    const labels=page.locator('.mapSector .mapLabel')
    await expect(labels).toHaveText(['Plan','Orchestrate','Ship','Measure','Message','Integrate'])
    const categories=(await labels.evaluateAll(items=>items.map(item=>getComputedStyle(item).fill))).map(rgb)
    const angles=categories.map(hue)
    if(angles[0]>180)angles[0]-=360
    const ranges=[[-12,12],[18,36],[42,60],[120,165],[195,225],[232,258]]
    expect(angles.every((h,i)=>h>=ranges[i][0]&&h<=ranges[i][1])).toBe(true)
    const colors=(await scale.evaluateAll(items=>items.map(item=>getComputedStyle(item).color))).map(rgb)
    expect(colors.every(c=>hue(c)>=265&&hue(c)<=290)).toBe(true)
    const steps=colors.map(contrast)
    expect(steps.every((c,i)=>i===0||c>steps[i-1])).toBe(true)
    expect(Math.min(...steps,...categories.map(contrast))).toBeGreaterThanOrEqual(4.5)
  }
})

test('Agent Runner separates run features and live progress from telemetry',async({page})=>{
  await page.goto('/#component/group-runner')
  const card=page.locator('#finder')
  const features=card.locator('.unitFeatures')
  await expect(card).not.toContainText('V1 proposal')
  await expect(card.locator('.unitIntro p')).toContainText(/local or cloud agent.*progress/)
  const list=features.getByRole('list',{name:'Features'})
  await expect(list.getByRole('listitem')).toHaveText(groups.find(g=>g.name==='Runner')!.features!)
  await expect(features.locator('svg,a')).toHaveCount(0)
  await expect(features).not.toContainText(/Workspace Manager|Ticket Handling|Run Telemetry/)
  const progress=card.locator('.flowSignal path')
  await expect(progress).toBeVisible()
  await expect(progress).not.toHaveAttribute('d',icons['group-telemetry'].path)
  await page.evaluate(()=>document.fonts.ready)
  for(const width of [1440,1024,390,320]){
    await page.setViewportSize({width,height:770})
    const bounds=await card.evaluate(el=>{
      const box=(s:string)=>el.querySelector(s)!.getBoundingClientRect()
      const text=box('.unitFeatures'),diagram=box('.componentGraphic')
      return {fits:el.scrollWidth<=el.clientWidth+1&&el.clientWidth<=innerWidth,
        beside:diagram.left>=text.right,
        stacked:text.bottom<=diagram.top&&diagram.bottom<=box('.unitCommands').top,
        brief:[...el.querySelectorAll('.unitFeatures li')].every(li=>
          li.getBoundingClientRect().height<=parseFloat(getComputedStyle(li).lineHeight)+1)}
    })
    expect(bounds).toMatchObject({fits:true,brief:true,...(width===1440?{beside:true}:{stacked:true})})
  }
})

test('the last link on a busy card is available immediately and Back restores the card',async({page})=>{
  await page.setViewportSize({width:320,height:780})
  await page.goto('/#components')
  await expect(page.locator('#mapLinks path').first()).toBeAttached()
  const targets=await page.locator('#mapLinks path').evaluateAll(paths=>paths.map(p=>p.getAttribute('data-to')))
  const counts=groups.map(({name,members:[id]})=>({name,id,count:targets.filter(t=>t===id).length}))
  const busiest=counts.sort((a,b)=>b.count-a.count)[0]
  await page.locator(`#stackMap [data-entry="${busiest.id}"]`).click()
  const card=page.locator('#finder')
  const dependents=card.locator('[data-direction=in] a')
  await expect(dependents).toHaveCount(busiest.count)
  const link=dependents.last()
  await expect(link).toBeVisible()
  const name=await link.innerText()
  const href=await link.getAttribute('href')
  await link.click()
  await expect(page).toHaveURL('/'+href)
  await expect(card.locator('h2')).toHaveText(name)
  await page.goBack()
  await expect(card.locator('h2')).toHaveText(busiest.name)
  await expect(link).toBeVisible()
})

test('proposed routes stay distinct from the skill and follow the selected component',async({page})=>{
  await page.goto('/#component/request')
  const card=page.locator('#finder')
  await expect(card.locator('code')).toHaveText(['/aiur-request','aiur request open'])
  await expect(card.getByLabel('Interfaces')).toContainText('Dashboard')
  await expect(card.getByLabel('Interfaces')).toContainText('SDK')
  await expect(card.getByLabel('Interfaces')).not.toContainText('CLI')
  await page.locator('.mapNode[data-id=group-runner] circle').click()
  await expect(card.locator('.unitCommands dt')).toHaveText(['Skill','CLI'])
  await expect(card.locator('code')).toHaveText(['/aiur-agent-run run','aiur agent run'])
  await expect(card.getByLabel('Interfaces')).toHaveCount(0)
  const diagram=card.getByRole('img',{name:/prompt.*agent.*workspace.*progress to your app.*exit status/i})
  await expect(diagram).toBeVisible()
  await expect(diagram.locator('.flowUnit')).toHaveText('Agent')
  await expect(diagram.locator('.flowWork')).toHaveText('Workspace')
  await expect(diagram.locator('.flowRecipient')).toHaveText('Your app')
  await expect(diagram.locator('.flowSignal')).toHaveText('Progress')
  await expect(diagram.locator('.flowWire .flow')).toHaveCount(5)
  await expect(diagram.locator('.flowWire .tip')).toHaveCount(5)
  await expect(diagram).not.toContainText(/Edit files|Run tests|Role|limits|Live|Reconnect|Cancel/)
  await expect(diagram.locator('.flowOutputs li')).toHaveText(['Output','Summary','Exit status'])
  for(const width of [1440,1280,1200,860,640,390,320]){
    await page.setViewportSize({width,height:780})
    expect(await diagram.evaluate(el=>{
      const box=(s:string)=>el.querySelector(s)!.getBoundingClientRect()
      const room=box('.flowUnit')
      return el.scrollWidth<=el.clientWidth+1 && el.clientWidth<=innerWidth &&
        box('.flowRecipient').bottom<room.top && box('.flowInput').right<room.left &&
        box('.flowOutputs').left>room.right && box('.flowSignal').bottom<=room.top &&
        box('.flowWork').top>room.bottom
    })).toBe(true)
  }
  expect(await diagram.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await expect.poll(() => diagram.evaluate(el => el.getAnimations({subtree:true})
    .filter(a => a instanceof CSSAnimation && a.animationName === 'flowPulse').length)).toBe(5)
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(card).not.toContainText('\u00b7')
})
