import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cachedCatalogStats, forgetCatalogStats } from '../src/lib/server/tourism-stats-cache'

function fake(results: Array<{ data?: unknown; error?: unknown }>) {
  let calls = 0
  const sb = { rpc: async () => results[Math.min(calls++, results.length - 1)] } as unknown as SupabaseClient
  return { sb, calls: () => calls }
}

test('i numeri restano in memoria e un timeout serve gli ultimi buoni', async () => {
  const timeout = { code: '57014', message: 'canceling statement due to statement timeout' }
  const f = fake([{ data: { organizations: 10 } }, { error: timeout }])
  assert.deepEqual(await cachedCatalogStats(f.sb, 'tourism_overview', 'u1'), { organizations: 10 })
  assert.deepEqual(await cachedCatalogStats(f.sb, 'tourism_overview', 'u1'), { organizations: 10 })
  assert.equal(f.calls(), 1)
  const stale = await cachedCatalogStats(f.sb, 'tourism_overview', 'u1', true)
  assert.equal(stale.organizations, 10)
  assert.equal(stale.stale, true)
  forgetCatalogStats('u1')
  await assert.rejects(cachedCatalogStats(f.sb, 'tourism_overview', 'u1'))
})

test('richieste insieme fanno una sola query', async () => {
  const f = fake([{ data: { ok: 1 } }])
  await Promise.all([1, 2, 3].map(() => cachedCatalogStats(f.sb, 'tourism_catalog_coverage', 'u2')))
  assert.equal(f.calls(), 1)
})
