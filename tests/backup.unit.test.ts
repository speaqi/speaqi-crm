import assert from 'node:assert/strict'
import test from 'node:test'
import { BACKUP_ORDER, BACKUP_TABLES, backupDegraded, backupErrorText, fetchAllRows } from '../src/lib/server/backup'

test('il backup non ha tabelle doppie e copre cio che non si rigenera', () => {
  assert.equal(new Set(BACKUP_TABLES).size, BACKUP_TABLES.length)
  for (const table of ['contacts', 'tourism_entities', 'tourism_site_sources', 'tourism_hubs', 'trade_fair_exhibitors', 'email_drafts', 'quote_signatures', 'office_agents', 'office_agent_runs', 'office_agent_outputs', 'office_budget_ledger']) {
    assert.ok((BACKUP_TABLES as readonly string[]).includes(table), `manca ${table}`)
  }
})

test('storico enorme e segreti restano fuori', () => {
  for (const table of ['tourism_revisions', 'gmail_accounts', 'automation_job_runs']) {
    assert.ok(!(BACKUP_TABLES as readonly string[]).includes(table), `${table} non va nel dump`)
  }
})

test('le tabelle senza id hanno la loro colonna di ordinamento', () => {
  for (const table of Object.keys(BACKUP_ORDER)) {
    assert.ok((BACKUP_TABLES as readonly string[]).includes(table), `${table} non e nell'elenco`)
  }
})

test('un backup e sano con il dump nello Storage e una copia su R2, anche se l\'email e troppo grande', () => {
  assert.equal(backupDegraded({ storage: 'ok', r2: 'ok', email: 'skipped_too_large' }), false)
})

test('senza copia fuori da Supabase, o con R2 in errore, il backup risulta degradato', () => {
  assert.equal(backupDegraded({ storage: 'ok', r2: 'not_configured', email: 'skipped_too_large' }), true)
  assert.equal(backupDegraded({ storage: 'ok', r2: 'R2 403', email: 'skipped_too_large' }), true)
  assert.equal(backupDegraded({ storage: 'boom', r2: 'ok', email: 'ok' }), true)
  assert.equal(backupDegraded({ storage: 'ok', r2: 'not_configured', email: 'ok' }), false)
  assert.equal(backupDegraded({ storage: 'ok', r2: 'not_configured', email: 'disabled' }), false)
})

/** Finto client PostgREST: tiene il conto di come e' stata chiesta ogni pagina. */
function fakeSupabase(rows: Record<string, unknown>[], fail?: { times: number; error: unknown }) {
  const calls: { gt?: unknown; range?: [number, number] }[] = []
  let failures = fail?.times ?? 0
  const client = {
    from: () => {
      const state: { column: string; gt?: unknown; limit?: number; range?: [number, number] } = { column: 'id' }
      const query: any = {
        select: () => query,
        order: (column: string) => ((state.column = column), query),
        limit: (n: number) => ((state.limit = n), query),
        gt: (_c: string, value: unknown) => ((state.gt = value), query),
        range: (from: number, to: number) => ((state.range = [from, to]), query),
        then: (resolve: (value: unknown) => void) => {
          calls.push({ gt: state.gt, range: state.range })
          if (failures > 0) {
            failures -= 1
            return resolve({ data: null, error: fail!.error })
          }
          const sorted = [...rows].sort((a, b) => String(a[state.column]).localeCompare(String(b[state.column])))
          const page = state.range
            ? sorted.slice(state.range[0], state.range[1] + 1)
            : sorted.filter((row) => state.gt === undefined || String(row[state.column]) > String(state.gt)).slice(0, state.limit)
          resolve({ data: page, error: null })
        },
      }
      return query
    },
  }
  return { client, calls }
}

test('i contatti si paginano per chiave, senza OFFSET, e arrivano tutti', async () => {
  const rows = Array.from({ length: 2500 }, (_, i) => ({ id: `c${String(i).padStart(5, '0')}` }))
  const { client, calls } = fakeSupabase(rows)
  const result = await fetchAllRows(client, 'contacts')
  assert.equal(result.length, 2500)
  assert.equal(new Set(result.map((row: any) => row.id)).size, 2500)
  assert.ok(calls.every((call) => call.range === undefined), 'nessuna pagina con OFFSET')
  assert.deepEqual(calls.map((call) => call.gt), [undefined, 'c00999', 'c01999'])
})

test('uno statement timeout si riprova, poi la pagina arriva', async () => {
  const { client, calls } = fakeSupabase([{ id: 'a' }], { times: 1, error: { code: '57014', message: 'canceling statement due to statement timeout' } })
  const result = await fetchAllRows(client, 'contacts')
  assert.equal(result.length, 1)
  assert.equal(calls.length, 2)
})

test('un errore di PostgREST si legge, non e\' piu\' [object Object]', () => {
  assert.equal(backupErrorText({ code: '57014', message: 'canceling statement due to statement timeout' }), '57014 · canceling statement due to statement timeout')
  assert.equal(backupErrorText(new Error('boom')), 'boom')
})

test('una tabella mancante non blocca la rotazione dei backup', async () => {
  const { isMissingTableError, backupKeepCount } = await import('../src/lib/server/backup')
  assert.equal(isMissingTableError({ code: '42P01', message: 'relation "x" does not exist' }), true)
  assert.equal(isMissingTableError({ code: 'PGRST205', message: "Could not find the table 'public.x'" }), true)
  assert.equal(isMissingTableError({ code: '57014', message: 'statement timeout' }), false)
  assert.equal(backupKeepCount(undefined), 7)
  assert.equal(backupKeepCount('3'), 3)
  assert.equal(backupKeepCount('0'), 7)
})
