import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulateDistribution } from '../src/lib/server/distribution-outreach'

// Database finto minimo: ogni tabella restituisce le sue righe; i filtri per tabella che contano qui sono simulati a mano.
function fakeAdmin(tables: Record<string, any[]>, writes: string[]) {
  return {
    from(table: string) {
      const state: { filters: Array<(r: any) => boolean> } = { filters: [] }
      const chain: any = {
        select: () => chain, order: () => chain, range: () => chain, limit: () => chain, gte: () => chain, neq: () => chain,
        not: () => chain, contains: () => chain, is: () => chain,
        eq: (c: string, v: any) => { state.filters.push((r) => r[c] === undefined || r[c] === v); return chain },
        in: (c: string, vs: any[]) => { state.filters.push((r) => r[c] === undefined || vs.includes(r[c])); return chain },
        ilike: (c: string, v: string) => { state.filters.push((r) => String(r[c] || '').toLowerCase() === v.toLowerCase()); return chain },
        insert: () => { writes.push(`insert ${table}`); return chain }, update: () => { writes.push(`update ${table}`); return chain },
        maybeSingle: () => Promise.resolve({ data: (tables[table] || []).filter((r) => state.filters.every((f) => f(r)))[0] ?? null, error: null }),
        then: (ok: any, ko: any) => Promise.resolve({ data: (tables[table] || []).filter((r) => state.filters.every((f) => f(r))), error: null }).then(ok, ko),
      }
      return chain
    },
    rpc: () => { writes.push('rpc'); return Promise.resolve({ data: null, error: null }) },
  }
}

const entity = (name: string, email: string, extra: Record<string, unknown> = {}) => ({ name, type_code: 'tour_operator', country_code: 'IT', website: `https://${email.split('@')[1]}`, email, disabled: false, details: {}, ...extra })

test('simulazione: chi riceverebbe le prime email e cosa leggerebbe, senza scrivere niente', async () => {
  const writes: string[] = []
  const admin = fakeAdmin({
    office_agents: [{ id: 'distribution', enabled: true, settings: { daily_new: 20 } }],
    partner_profiles: [
      { entity_id: 'a', value: 80, next: 'write', guide_slugs: ['roma', 'napoli'], national: false, activities: ['incoming'], abroad: [], site_quotes: [], entity: entity('Viaggi Rossi', 'info@viaggirossi.it') },
      { entity_id: 'b', value: 70, next: 'write', guide_slugs: ['napoli'], national: false, activities: ['agency'], abroad: [], site_quotes: [], entity: entity('Agenzia Bianchi', 'info@bianchi.it', { type_code: 'travel_agency' }) },
      { entity_id: 'c', value: 90, next: 'write', guide_slugs: ['roma'], national: false, activities: ['incoming'], abroad: [], site_quotes: [], entity: entity('Stesso Dominio Srl', 'booking@viaggirossi.it') },
      { entity_id: 'd', value: 85, next: 'write', guide_slugs: ['roma'], national: false, activities: ['incoming'], abroad: [], site_quotes: [], entity: entity('Disiscritto Tour', 'info@disiscritto.it') },
    ],
    tourism_distribution: [],
    distribution_outreach: [],
    distribution_templates: [],
    contacts: [{ email: 'info@disiscritto.it', email_unsubscribed_at: '2026-11-01' }],
    commercial_suppressions: [], gmail_messages: [], deals: [],
  }, writes)
  const result = await simulateDistribution(admin as any, 'u1', { now: new Date('2026-12-15T09:30:00Z') })
  assert.deepEqual(writes, [], 'la simulazione non scrive')
  const names = result.emails.map((e) => e.name)
  assert.ok(names.includes('Agenzia Bianchi'))
  assert.equal(names.filter((n) => n === 'Viaggi Rossi' || n === 'Stesso Dominio Srl').length, 1, 'un contatto per dominio')
  assert.ok(!names.includes('Disiscritto Tour'))
  assert.ok(result.skipped.some((s) => s.startsWith('Disiscritto Tour: disiscritto')))
  for (const e of result.emails) {
    assert.equal(e.offer, 'packages')
    assert.ok(e.subject.includes('prezzo da operatore'))
    assert.ok(e.body.includes('14,90 €') && !e.body.includes('{{'))
  }
  assert.equal(result.agent.daily_new, 20)
  assert.equal(result.emails[0].sends, 'adesso (orario d’ufficio)')
})
