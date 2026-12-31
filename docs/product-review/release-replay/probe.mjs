// A fresh player process supplies just a route, test input and local socket. It has no controller API.
import assert from 'node:assert/strict'
import { get } from 'node:http'
const [socketPath, route, id] = process.argv.slice(2)
assert.match(route, /^\/(play|practice)$/)
assert.match(id, /^P[0-9]+$/)
const test = new URLSearchParams({ x: '4', previous: '7', frames: '7,8,8,9', pressed: '1' })
const request = get({ socketPath, path: route + '?' + test, agent: false, headers: { 'x-probe': id } }, response => {
  let data = ''
  response.setEncoding('utf8')
  response.on('data', chunk => { data += chunk })
  response.on('end', () => {
    const status = response.statusCode
    const receipt = status === 200 ? JSON.parse(data) : null
    console.log(JSON.stringify({ status, id, receipt }))
  })
})
request.setTimeout(3000, () => request.destroy(new Error('local read timed out')))
