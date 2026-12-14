import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'

import { buildFairImportPlan, planSummary } from '../src/lib/fair-import-plan'
import { createFairEntities, loadFairPlan, writeFairRows } from '../src/lib/server/fair-import'
import { FAIR_DATASETS } from '../src/lib/server/fair-datasets'
import type { CatalogEntity, FairDataset, FairSourceRow } from '../src/lib/trade-fair-import'

function row(partial: Partial<FairSourceRow> & { name: string }): FairSourceRow {
  return { source_id: null, country_name: null, country_code: null, city: null, website: null, email: null, phone: null, hall: null, stand: null, category: null, description: null, parent: null, source_url: 'https://example.org/espositori', ...partial }
}

const datasets: FairDataset[] = [
  { fair: 'bit-2027', label: 'BIT Milano 2027', short: 'BIT', source: 'x', exhibitors: [
    row({ name: 'Rossi Viaggi S.r.l.', country_code: 'IT', website: 'https://rossiviaggi.it', category: 'Tour operator' }),
    row({ name: 'Visit Esempio', country_code: 'ES', website: 'https://visitesempio.es' }),
    row({ name: 'Senza Paese Ltd' }),
  ] },
  { fair: 'itb-2027', label: 'ITB Berlino 2027', short: 'ITB', source: 'x', exhibitors: [
    row({ name: 'Rossi Viaggi', country_code: 'IT', stand: '1.2/A', email: 'info@rossiviaggi.it' }),
    row({ name: 'Nuova DMC GmbH', country_code: 'DE', category: 'DMC' }),
  ] },
]

/** Un Supabase finto con quello che l'import tocca: catalogo, tassonomia, tourism_import, righe di fiera. */
function fakeSupabase(catalog: CatalogEntity[]) {
  const rows = new Map<string, Record<string, unknown>>()
  let seq = 0
  const calls = { imports: 0, upserts: 0 }
  const client = {
    from(table: string) {
      const filters: Record<string, unknown> = {}
      let gt = ''
      const q = {
        select() { return q },
        eq(col: string, val: unknown) { filters[col] = val; return q },
        gt(_col: string, val: string) { gt = val; return q },
        order() { return q },
        limit() {
          if (table === 'tourism_entities') {
            return Promise.resolve({ data: catalog.filter((e) => e.id > gt).sort((a, b) => a.id.localeCompare(b.id)), error: null })
          }
          if (table === 'trade_fair_exhibitors') {
            return Promise.resolve({ data: [...rows.values()].filter((r) => r.fair === filters.fair), error: null })
          }
          return Promise.resolve({ data: [], error: null })
        },
        then(resolve: (v: unknown) => void) {
          resolve({ data: table === 'tourism_taxonomy' ? [{ code: 'tour_operator' }, { code: 'dmo' }, { code: 'dmc' }, { code: 'other' }] : [], error: null })
        },
        upsert(batch: Record<string, unknown>[]) {
          calls.upserts += 1
          for (const r of batch) {
            const key = `${r.fair}|${r.slug}`
            rows.set(key, { ...(rows.get(key) || {}), ...r })
          }
          return Promise.resolve({ error: null })
        },
      }
      return q
    },
    rpc(name: string, args: { p_records: Record<string, unknown>[] }) {
      assert.equal(name, 'tourism_import')
      calls.imports += 1
      const ids = args.p_records.map((r) => {
        seq += 1
        const id = `00000000-0000-0000-0000-${String(seq).padStart(12, '0')}`
        catalog.push({ id, name: String(r.name), country_code: String(r.country_code), website: (r.website as string) || null, aliases: [] })
        return id
      })
      return Promise.resolve({ data: { ids, created: ids.length, duplicates: 0 }, error: null })
    },
  }
  return { client: client as unknown as SupabaseClient, rows, calls, catalog }
}

describe('import delle fiere', () => {
  test('il piano ritrova il catalogo, unisce le fiere e lascia fuori chi non ha un paese', () => {
    const catalog: CatalogEntity[] = [{ id: 'a0000000-0000-0000-0000-000000000001', name: 'Visit Esempio', country_code: 'ES', website: 'https://visitesempio.es', aliases: [] }]
    const s = planSummary(buildFairImportPlan(datasets, catalog))
    assert.equal(s.companies, 4)
    assert.equal(s.multi_fair, 1)
    assert.equal(s.existing, 1)
    assert.equal(s.to_create, 2)
    assert.equal(s.no_country, 1)
  })

  test('a passi come la pagina: enti creati una volta, righe collegate, rilancio senza doppioni', async () => {
    const fake = fakeSupabase([])
    // Primo passo: crea gli enti che mancano.
    let plan = await loadFairPlan(fake.client, datasets)
    assert.equal(plan.toCreate.length, 3)
    const first = await createFairEntities(fake.client, plan, 400)
    assert.equal(first.created, 3)
    // Ripianificando, gli enti appena creati si ritrovano: niente da creare.
    plan = await loadFairPlan(fake.client, datasets)
    assert.equal(plan.toCreate.length, 0)
    for (const d of datasets) await writeFairRows(fake.client, plan, d.fair, 'owner')
    const bit = [...fake.rows.values()].filter((r) => r.fair === 'bit-2027')
    const itb = [...fake.rows.values()].filter((r) => r.fair === 'itb-2027')
    assert.equal(bit.length, 3)
    assert.equal(itb.length, 2)
    // La stessa azienda in due fiere punta allo stesso ente.
    const rossiBit = bit.find((r) => String(r.name).startsWith('Rossi'))!
    const rossiItb = itb.find((r) => String(r.name).startsWith('Rossi'))!
    assert.ok(rossiBit.entity_id)
    assert.equal(rossiBit.entity_id, rossiItb.entity_id)
    // Senza paese: riga di fiera sì, ente no.
    assert.equal(bit.find((r) => String(r.name).startsWith('Senza'))!.entity_id, undefined)
    // Il rilancio non crea enti e aggiorna le righe.
    fake.rows.get(`bit-2027|${rossiBit.slug}`)!.status = 'contacted'
    plan = await loadFairPlan(fake.client, datasets)
    const again = await createFairEntities(fake.client, plan, 400)
    assert.equal(again.processed, 0)
    const rows = await writeFairRows(fake.client, plan, 'bit-2027', 'owner')
    assert.equal(rows.inserted, 0)
    assert.equal(rows.updated, 3)
    assert.equal(fake.rows.get(`bit-2027|${rossiBit.slug}`)!.status, 'contacted')
  })

  test('gli elenchi delle quattro fiere sono nel bundle del server', () => {
    assert.deepEqual(FAIR_DATASETS.map((d) => d.fair).sort(), ['bit-2027', 'bmt-2026', 'fitur-2027', 'itb-2027'])
    for (const d of FAIR_DATASETS) assert.ok(d.exhibitors.length > 100, d.fair)
  })
})
