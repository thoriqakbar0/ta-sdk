import assert from 'node:assert/strict'
import type { simulation } from 'ta-sdk/dst'
import { defineFlags } from 'ta-sdk/flags'
import config from './flags.json' with { type: 'json' }

// A seed determines which workspaces and actors participate in this rollout.
export default function rollout(sim: ReturnType<typeof simulation>) {
  const workspaces = Array.from({ length: 250 }, (_, i) => 'team-' + i + '-' + sim.random())
  const previous = new Set<string>()
  const stages = []
  for (const percent of [0, 10, 50, 100]) {
    const flags = defineFlags({ ...config, 'new-inbox': { ...config['new-inbox'], rollout: percent } })
    for (const workspaceId of workspaces) {
      const enabled = flags.enabled('new-inbox', { workspaceId, userId: 'owner' })
      assert.equal(flags.enabled('new-inbox', { workspaceId, userId: 'viewer' }), enabled)
      if (previous.has(workspaceId)) assert.ok(enabled, 'A workspace lost access during expansion')
      if (enabled) previous.add(workspaceId)
    }
    assert.equal(flags.enabled('new-inbox', { workspaceId: 'legacy' }), false)
    assert.equal(flags.enabled('new-inbox', { workspaceId: 'acme' }), true)
    stages.push({ at: sim.now(), percent, enabled: previous.size })
    if (percent < 100) sim.advance(86_400_000)
  }
  assert.equal(stages[0].enabled, 0)
  assert.equal(previous.size, workspaces.length)
  return stages
}
