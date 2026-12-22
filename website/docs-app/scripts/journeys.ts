import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { research } from './audit'

export interface Artifact {
  kind:'settings'|'tickets'|'capacity'|'brief'|'channels'|'mock'|'prototype'|'fleet'|'listeners'|'review'
  label:string
  columns:string[]
  rows:string[][]
  approved?:string
  from?:string
}

export interface Stage {
  id: string
  title: string
  result: string
  participants: string[]
  messages: [number, number, string][]
  tools: [string, string, boolean][]
  details: [string, string][]
  commands: string[]
  artifacts?: Artifact[]
  estimates?: Record<string,number>
  recovery: [string, string]
}

export type Example = { id:string, tab:string, prompt:string, steps:Stage[] }
export const stories = research + '/implementation/launch/journeys.json'
export const groups = research + '/implementation/integration/groups.json'

export function readExamples(root:string):Example[] {
  const routes:Example[]=JSON.parse(readFileSync(resolve(root,stories),'utf8'))
  const seen=new Set<string>()
  for (const {steps} of routes) for (const {id,tools} of steps) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || seen.has(id)) throw Error('Invalid overview anchor '+id)
    for (const [slug,caption] of tools) {
      if (typeof caption !== 'string' || !caption.trim()) throw Error('Missing component caption for '+id+'/'+slug)
    }
    seen.add(id)
  }
  return routes
}

export function overviewSearch(root:string) {
  const routes=readExamples(root)
  const title='How Aiur works'
  return [
    { titles:[title], text:['V1 overview', ...routes.map(r=>r.prompt)].join(' ') },
    ...routes.flatMap(({tab,steps})=>steps.map(step=>({
      titles:[title,tab,step.title],
      anchor:step.id,
      text:[step.result, ...step.participants, ...step.details.map(([summary])=>summary),
        ...step.commands, ...(step.artifacts ?? []).map(out=>out.label), step.recovery[0]].filter(Boolean).join(' ')
    })))
  ]
}
