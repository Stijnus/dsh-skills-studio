/**
 * Client/host contract: the browser half must send exactly the mutation marker
 * the host requires. Drift here turns every save into a 403.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { CLIENT_MARKER_HEADER, CLIENT_MARKER_VALUE } from '../src/api.js'

test('client postJson sends the host mutation marker with a JSON content type', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const start = source.indexOf('function postJson(')
  assert.ok(start >= 0, 'client.js exposes postJson')
  const block = source.slice(start, start + 800)
  assert.ok(
    block.includes(`'${CLIENT_MARKER_HEADER}': '${CLIENT_MARKER_VALUE}'`),
    `postJson must send "${CLIENT_MARKER_HEADER}: ${CLIENT_MARKER_VALUE}"`,
  )
  assert.ok(
    block.includes("'content-type': 'application/json'"),
    'postJson must send content-type application/json',
  )
})
