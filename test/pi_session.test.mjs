import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { ModelRegistry } from '@earendil-works/pi-coding-agent'

import { createPiSession } from '../src/pi-session.js'
import { compactToolResult } from '../vendor/pi-post-compact/dist/compact.js'

test('pi SDK prompts, loads post-compact and reopens the carrier session', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-session-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cwd = join(root, 'workspace')
  const agentDir = join(root, 'agent')
  const sessionDir = join(cwd, '.pi-sessions')
  await mkdir(cwd)
  await mkdir(agentDir)
  const extension = fileURLToPath(new URL('../vendor/pi-post-compact/dist/index.js', import.meta.url))
  await writeFile(join(agentDir, 'settings.json'), JSON.stringify({ extensions: [extension] }))

  const requests = []
  const server = createServer(async (req, res) => {
    req.setEncoding('utf8')
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({ path: req.url, auth: req.headers.authorization, ...JSON.parse(body) })
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const chunk = { id: 'test', object: 'chat.completion.chunk', model: 'carrier-test' }
    res.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { content: 'Test response' }, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))

  const options = {
    cwd,
    agentDir,
    sessionDir,
    agentConfig: {
      model: 'carrier-test',
      system_prompt: 'Carrier instructions.',
      credentials: { OPENAI_API_KEY: 'carrier-test-key' },
      extra: {
        llm_base_url: `http://127.0.0.1:${server.address().port}/v1`,
        llm_api_key_env: 'OPENAI_API_KEY',
      },
    },
  }
  const created = await createPiSession(options)
  t.after(created.dispose)
  const { session, events } = created
  let stats
  events.on('post-compact:stats', (payload) => { stats = payload })
  await session.prompt('Test prompt')
  assert.equal(session.getLastAssistantText(), 'Test response')
  assert.ok(stats?.metaUsage)
  assert.equal(requests[0].path, '/v1/chat/completions')
  assert.equal(requests[0].auth, 'Bearer carrier-test-key')
  assert.equal(requests[0].model, 'carrier-test')
  assert.match(requests[0].messages[0].content, /Carrier instructions\./)
  assert.match(requests[0].messages[0].content, /post_compact/)

  const summary = await compactToolResult(
    'Tool output',
    { exact: false, reason: 'test' },
    'custom-llm/carrier-test',
    new ModelRegistry(session.modelRuntime),
  )
  assert.equal(summary?.text, 'Test response')
  assert.equal(requests[1].auth, 'Bearer carrier-test-key')

  const reopened = await createPiSession({ ...options, sessionFile: session.sessionFile })
  t.after(reopened.dispose)
  assert.equal(reopened.session.sessionId, session.sessionId)
  assert.equal(reopened.session.getLastAssistantText(), 'Test response')
})

test('creates a session with the installed Pi SDK', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'pi-session-test-'))
  const agentDir = join(cwd, 'agent')
  const sessionDir = join(cwd, 'sessions')
  let result
  try {
    await mkdir(agentDir)
    result = await createPiSession({
      cwd,
      agentDir,
      sessionDir,
      agentConfig: {
        model: 'test-model',
        credentials: { ANTHROPIC_API_KEY: 'test-key' },
        extra: { llm_base_url: 'http://127.0.0.1:1/v1' },
      },
    })
    assert.equal(result.session.model?.id, 'test-model')
  } finally {
    result?.dispose()
    await rm(cwd, { recursive: true, force: true })
  }
})
