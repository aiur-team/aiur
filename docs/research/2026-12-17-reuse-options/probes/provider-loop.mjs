// Isolated SDKs with scripted models and a fake receiver. No credentials or live model.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
const from = folder => createRequire(resolve(process.argv[2], folder, 'package.json'))
globalThis.fetch = async () => { throw Error('Unexpected network request in offline fixture') }
const vercel = from('ai-vercel')
const openai = from('agents')
const {ToolLoopAgent, isStepCount, tool} = vercel('ai')
const {MockLanguageModelV4} = vercel('ai/test')
const {Agent, Runner, Usage, MaxTurnsExceededError, setTracingDisabled} = openai('@openai/agents')
setTracingDisabled(true)

const prompt = 'Exercise the fake receiver'
const tools = ['left','right']
const names = n => tools.map(target => ({id:target + '-' + n, args:JSON.stringify({target})}))
async function runVercel(script, execute) {
  const z = vercel('zod')
  const model = new MockLanguageModelV4({
    async doGenerate() {
      const requests = script()
      return {
        content:requests.length
          ? requests.map(r => ({type:'tool-call',toolName:'publish',toolCallId:r.id,input:r.args}))
          : [{type:'text',text:'done'}],
        finishReason:{unified:requests.length ? 'tool-calls' : 'stop',raw:undefined},
        warnings:[],
        usage:{inputTokens:{total:10,noCache:6,cacheRead:4,cacheWrite:0},outputTokens:{total:2,text:2,reasoning:0}}
      }
    }
  })
  const agent = new ToolLoopAgent({
    model, maxRetries:0, stopWhen:isStepCount(2),
    tools:{publish:tool({inputSchema:z.object({target:z.string()}),execute})}
  })
  const result = await agent.generate({prompt})
  assert.equal(result.totalUsage.inputTokens, 20)
  assert.equal(result.totalUsage.outputTokens, 4)
  assert.equal(result.totalUsage.inputTokenDetails.cacheReadTokens, 8)
  return result.text === 'done' ? 'text' : result.finishReason
}

async function runOpenAI(script, execute) {
  const z = openai('zod')
  const model = {
    async getResponse() {
      const requests = script()
      return {
        output:requests.length
          ? requests.map(r => ({type:'function_call',name:'publish',callId:r.id,arguments:r.args}))
          : [{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'done'}]}],
        usage:new Usage({requests:1,inputTokens:10,outputTokens:2,totalTokens:12,inputTokensDetails:[{cached_tokens:4}]})
      }
    },
    getStreamedResponse() { throw Error('Unexpected streaming call') }
  }
  const publish = openai('@openai/agents').tool({
    name:'publish', description:'Record a fake action', parameters:z.object({target:z.string()}), execute
  })
  const runner = new Runner({tracingDisabled:true})
  try {
    const result = await runner.run(new Agent({name:'fixture',model,tools:[publish]}),prompt,{maxTurns:2})
    assert.equal(result.state.usage.inputTokens,20)
    assert.equal(result.state.usage.outputTokens,4)
    assert.deepEqual(result.state.usage.inputTokensDetails,[{cached_tokens:4},{cached_tokens:4}])
    assert.equal(result.finalOutput,'done')
    return 'text'
  } catch(e) {
    if (e instanceof MaxTurnsExceededError) return 'limit'
    throw e
  }
}
for (const sdk of [runVercel,runOpenAI]) {
  for (const mode of ['finish','repeat','keyed']) {
    let requests = 0
    const calls = []
    const accepted = []
    function script() {
      assert(++requests <= 2)
      return requests === 2 && mode === 'finish' ? [] : names(requests)
    }
    const status = await sdk(script, async ({target}) => {
      calls.push(target)
      if (mode === 'keyed' && accepted.includes(target)) return 'duplicate'
      accepted.push(target)
      return 'simulated'
    })
    assert.equal(requests, 2)
    assert.equal(calls.length, mode === 'finish' ? 2 : 4)
    assert.equal(accepted.length, mode === 'repeat' ? 4 : 2)
    assert.equal(status, mode === 'finish' ? 'text' : sdk === runVercel ? 'tool-calls' : 'limit')
    console.log(sdk.name, mode, requests, 'model calls,', calls.length, 'tool executions,', accepted.length, 'accepted.', status)
  }
}
