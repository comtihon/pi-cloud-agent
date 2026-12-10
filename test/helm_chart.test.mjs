// The chart's agent-identity switch (needs the helm CLI; skipped without it).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const hasHelm = spawnSync('helm', ['version'], { encoding: 'utf8' }).status === 0
const render = (...args) => {
  const r = spawnSync('helm', ['template', 'r', join(root, 'helm'), ...args], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}

test('agent identity is off by default', { skip: !hasHelm }, () => {
  const out = render()
  assert.doesNotMatch(out, /serviceAccountToken/)
  assert.doesNotMatch(out, /ACP_PROXY_AGENT_TOKEN_FILE/)
})

test('agentIdentity.enabled mounts a projected token and points acp-web-proxy at it', { skip: !hasHelm }, () => {
  const out = render('--set', 'agentIdentity.enabled=true', '--set-string', 'agentIdentity.audience=carrier-x')
  assert.match(out, /serviceAccountToken:\n\s+audience: "carrier-x"\n\s+expirationSeconds: 600\n\s+path: token/)
  assert.match(out, /name: agent-identity\n\s+mountPath: \/var\/run\/secrets\/carrier\n\s+readOnly: true/)
  assert.match(out, /name: ACP_PROXY_AGENT_TOKEN_FILE\n\s+value: \/var\/run\/secrets\/carrier\/token/)
})

test('the image config sends the token only when the chart provides it', () => {
  const cfg = readFileSync(join(root, 'docker/acp-web-proxy.yaml'), 'utf8')
  assert.match(cfg, /broker:\n\s+agent_token_file: env:ACP_PROXY_AGENT_TOKEN_FILE/)
})
