import { expect, test } from '@playwright/test'
import { groups, readMore } from './support/groups'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('card controls wrap through filtered results, update the map and restore focus', async ({ page }) => {
  await page.goto('/?category=ship#components')
  const cards = page.locator('#results .mapChip:not([data-muted])')
  await expect(cards).toHaveCount(6)
  // Paging follows the circle's category order, independent of stack layers.
  const ids = await page.locator('#mapNodes .mapNode.near').evaluateAll(nodes => nodes.map(el => el.getAttribute('data-id')!))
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
  await expect(card.locator('[data-direction="out"] a')).toHaveText('Contracts')
  await expect(card.locator('[data-direction="in"] a')).toHaveText(['Alerts','GitHub'])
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
      const [outgoing,incoming]=Array.from(el.querySelectorAll('.edgeList>div'),node=>node.getBoundingClientRect())
      const labelsAbove=Array.from(el.querySelectorAll('.edgeList>div')).every(group=>
        group.querySelector('dt')!.getBoundingClientRect().bottom<=group.querySelector('a')!.getBoundingClientRect().top)
      return {fits:el.scrollWidth<=el.clientWidth+1&&box.width<=innerWidth,
        docs:link.top>=right.bottom&&Math.abs(link.right-el.querySelector('#about')!.getBoundingClientRect().right)<1&&box.bottom-link.bottom<28,
        footer:outgoing.top>=commands.bottom&&incoming.top>=commands.bottom&&
          Math.abs(outgoing.left-commands.left)<1&&(link.left>incoming.right||link.top>=incoming.bottom),
        edges:labelsAbove&&outgoing.right<incoming.left&&Math.abs(outgoing.top-incoming.top)<1,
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

test('all 76 tool links lead to 44 compact cards with the right diagrams, providers and guides',async({page})=>{
  const {components}:typeof import('../public/directory.json')=await (await page.request.get('/directory.json')).json()
  expect(components).toHaveLength(76)
  const tools = new Map(components.map(c => [c.id,c]))
  const cards = groups.map(({members,name,summary,features,diagram})=>{
    const lead=tools.get(members[0])!
    const providers=members.flatMap(id=>tools.get(id)!.providers??[])
    return {
      name,summary:summary||lead.summary,features:features??lead.features,diagram:diagram??lead.diagram,
      links:members.map(id=>({id,href:readMore(id)})),providers
    }
  })
  expect(cards.flatMap(c=>c.links.map(l=>l.id)).sort()).toEqual([...tools.keys()].sort())
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:850})
    await page.goto('/#components')
    await expect(page.locator('#results [data-entry]')).toHaveCount(44)
    const errors=await page.evaluate(async rows=>{
      await document.fonts.ready
      const errors:string[]=[]
      const card=document.querySelector('#finder')!
      const body=card.querySelector('#about')!
      const inner=(selector:string)=>body.querySelector(selector)!.getBoundingClientRect()
      const positions=new Set<number>()
      for(const {name,summary,features,diagram:d,links,providers} of rows){
        const id=links[0].id
        document.querySelector<HTMLElement>(`#results [data-entry="${id}"]`)!.click()
        const graphic=card.querySelector('.componentGraphic[role=img]')
        if(!graphic||card.querySelector('h2')?.textContent!==name){errors.push(id+' missing card or diagram');continue}
        if(body.querySelector('.toolPicker'))errors.push(id+' unexpected tool switcher')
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
             document.querySelector('[data-strip-id][aria-pressed=true]')?.getAttribute('data-strip-id')!==id)
            errors.push(link.id+' changed group or lost guide')
        }
      }
      if(positions.size!==1)errors.push('The pager moved '+[...positions])
      return errors
    },cards)
    expect(errors,`Card checks at ${width}px`).toEqual([])
  }
})

test('Model Registry includes optional account skills and points to their transfer owner', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?category=usage&level=4#components')
  const tile = page.locator('#results [data-entry="group-providers"]')
  await expect(tile).toHaveAccessibleName('Models')
  await tile.click()
  await expect(page.locator('.mapNode[data-id="group-providers"]')).toHaveAttribute('aria-current', 'true')
  const card = page.getByRole('article', { name: 'Models' })
  await expect(card.locator('.previewTag')).toHaveText('V1 proposal')
  const commands = card.locator('.unitCommands')
  await expect(card.locator('.accountSkills')).not.toHaveAttribute('open')
  await card.locator('.accountSkills summary').click()
  await expect(commands.locator('dt')).toHaveText(['Skill', 'CLI', 'Library', 'Optional account skills', 'Optional skills from Artifact Bridge'])
  await expect(commands.locator('code').first()).toHaveText('/aiur-usage choose')
  await expect(commands.locator('[aria-label^="Optional account skills "]')).toHaveText(['/aiur-login', '/setup-switch-login', '/new', '/switch-login'])
  await expect(commands.locator('[aria-label^="Optional skill "]')).toHaveText(['/artifact-bridge', '/artifact-sync'])
  await expect(card.getByText('aiur provider choose')).toBeVisible()
  await expect(card.locator('[data-direction="out"] a')).toHaveText(['Budget', 'Usage'])
  await card.getByRole('link', { name: 'Artifact Bridge' }).click()
  await expect(page.locator('#componentName')).toHaveText('Artifacts')
  await expect(page.locator('#componentStrip [aria-pressed=true]')).toHaveAttribute('data-strip-id','artifact-bridge')
  await page.goBack()
  await expect(card).toBeVisible()
  await expect(page.locator('#mapLegend [aria-pressed=true]')).toHaveAttribute('data-legend','usage')
  await expect(page.locator('#componentStrip [aria-pressed=true]')).toHaveAttribute('data-strip-id','group-providers')
  await expect(page.locator('#componentStrip button')).toHaveCount(await page.locator('#results [data-entry]:not([data-muted])').count())
  await card.getByRole('link', { name: 'Read more' }).click()
  await expect(page).toHaveURL(/\/docs\/components\/group-providers$/)
  await expect(page.locator('#brief-title')).toHaveText('Model Registry')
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

test('Agent Runner separates run features and live progress from its dependents',async({page})=>{
  await page.goto('/#component/group-runner')
  const card=page.locator('#finder')
  const features=card.locator('.unitFeatures')
  await expect(card.locator('.previewTag')).toHaveText('V1 proposal')
  await expect(card.locator('.unitIntro p')).toContainText(/local or cloud agent.*progress/)
  const list=features.getByRole('list',{name:'Features'})
  await expect(list.getByRole('listitem')).toHaveText([/Check which tools are available/,/Set tool and time limits/,/Reconnect without starting over/])
  await expect(features.locator('svg,a')).toHaveCount(0)
  await expect(features).not.toContainText(/Workspace Manager|Ticket Handling|Run Telemetry/)
  const progress=card.locator('.flowSignal path')
  const telemetry=card.locator('.edgeList a[href="#component/group-telemetry"] path')
  await expect(progress).toBeVisible()
  await expect(telemetry).toBeVisible()
  expect(await progress.getAttribute('d')).not.toBe(await telemetry.getAttribute('d'))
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
  const dependents=card.locator('[data-direction=in]')
  await expect(dependents.locator('dt')).toHaveText('Used to build')
  for(const [id,name] of [['group-telemetry','History'],['group-tickets','Tickets']]){
    await dependents.getByRole('link',{name}).click()
    await expect(page).toHaveURL(new RegExp('#component/'+id+'$'))
    await expect(card.locator('h2')).toHaveText(name)
    await expect(list.getByRole('listitem')).toHaveCount(groups.find(group=>group.name===name)!.features!.length)
    await expect(features).not.toContainText('Set tool and time limits')
    await page.goBack()
    await expect(card.locator('h2')).toHaveText('Runner')
  }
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
  const peers = card.locator('.edgeList a')
  const backgrounds = await peers.evaluateAll(nodes => nodes.map(el => ({
    family: el.getAttribute('data-family'), fill: getComputedStyle(el).backgroundColor
  })))
  expect(new Set(backgrounds.map(b => b.family)).size).toBeGreaterThan(1)
  for (const a of backgrounds) for (const b of backgrounds) {
    expect(a.fill === b.fill).toBe(a.family === b.family)
  }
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
  await page.setViewportSize({width:1280,height:720})
  await page.locator('.mapNode[data-id=group-testing] circle').click()
  await expect(card.locator('.edgeList a')).toHaveCount(0)
  await expect(card).toContainText('Project-wide checks')
  await page.locator('.mapNode[data-id=shared-contracts] circle').click()
  await expect(card.locator('[data-direction=in] a')).toHaveCount(15)
  await expect(card.locator('details')).not.toHaveAttribute('open')
  await card.locator('summary').click()
  await expect(card.locator('[data-direction=in] a').last()).toBeVisible()
  await expect(card).not.toContainText('\u00b7')
})
