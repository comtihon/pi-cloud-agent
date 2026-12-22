import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createPiSession } from '../src/pi-session.js'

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
