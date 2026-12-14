import type { SupabaseClient } from '@supabase/supabase-js'
import type { CatalogEntity, FairDataset } from '../trade-fair-import'
import { buildFairImportPlan, FAIR_IMPORT_CHUNK, fairEntityRecord, fairRows, FairImportPlan, resolveSameAs } from '../fair-import-plan'

/**
 * La parte con il database dell'import delle fiere. Gira con il client della sessione
 * del titolare: `tourism_import` vuole `auth.uid()` e le scritture passano dalla RLS.
 */

export async function loadFairCatalog(supabase: SupabaseClient): Promise<CatalogEntity[]> {
  const rows: CatalogEntity[] = []
  let last = '00000000-0000-0000-0000-000000000000'
  for (;;) {
    const { data, error } = await supabase
      .from('tourism_entities')
      .select('id,name,country_code,website,aliases')
      .eq('kind', 'organization')
      .gt('id', last)
      .order('id', { ascending: true })
      .limit(1000)
    if (error) throw error
    if (!data?.length) break
    rows.push(...(data as CatalogEntity[]))
    last = data[data.length - 1].id
    if (data.length < 1000) break
  }
  return rows
}

export async function loadFairPlan(supabase: SupabaseClient, datasets: FairDataset[]) {
  return buildFairImportPlan(datasets, await loadFairCatalog(supabase))
}

async function validTypes(supabase: SupabaseClient) {
  const { data, error } = await supabase.from('tourism_taxonomy').select('code')
  if (error) throw error
  return new Set((data || []).map((t: { code: string }) => t.code))
}

/** Crea fino a `limit` enti nuovi (i primi del piano). Rilanciare non raddoppia: `tourism_import` ritrova nome e paese. */
export async function createFairEntities(supabase: SupabaseClient, plan: FairImportPlan, limit = Infinity, onChunk?: (done: number, total: number) => void) {
  const types = await validTypes(supabase)
  const byFair = new Map(plan.datasets.map((d) => [d.fair, d]))
  const today = new Date().toISOString().slice(0, 10)
  const todo = plan.toCreate.slice(0, limit)
  let created = 0
  let duplicates = 0
  for (let i = 0; i < todo.length; i += FAIR_IMPORT_CHUNK) {
    const chunk = todo.slice(i, i + FAIR_IMPORT_CHUNK)
    const { data, error } = await supabase.rpc('tourism_import', { p_records: chunk.map((p) => fairEntityRecord(p, byFair, types, today)), p_relations: [] })
    if (error) throw new Error(`tourism_import (blocco ${i / FAIR_IMPORT_CHUNK + 1}): ${error.message}`)
    const ids: string[] = data.ids
    chunk.forEach((p, k) => { p.entityId = ids[k] })
    created += Number(data.created || 0)
    duplicates += Number(data.duplicates || 0)
    onChunk?.(Math.min(i + FAIR_IMPORT_CHUNK, todo.length), todo.length)
  }
  resolveSameAs(plan.plans)
  return { created, duplicates, processed: todo.length }
}

/** Scrive le righe di una fiera, collegate agli enti del piano. */
export async function writeFairRows(supabase: SupabaseClient, plan: FairImportPlan, fair: string, userId: string) {
  const { data: existing, error } = await supabase
    .from('trade_fair_exhibitors')
    .select('slug,status,contact_person,sos_manual,ttg_flags,meeting_outcome')
    .eq('user_id', userId)
    .eq('fair', fair)
    .limit(20000)
  if (error) throw error
  const known = new Map<string, Record<string, unknown>>((existing || []).map((r: Record<string, unknown>) => [String(r.slug), r]))
  const records = fairRows(plan, fair, userId, known, new Date().toISOString())
  // PostgREST vuole le stesse chiavi in ogni riga di un blocco: righe con ente e senza ente vanno separate.
  for (const group of [records.filter((r) => 'entity_id' in r), records.filter((r) => !('entity_id' in r))]) {
    for (let i = 0; i < group.length; i += FAIR_IMPORT_CHUNK) {
      const { error: upsertError } = await supabase.from('trade_fair_exhibitors').upsert(group.slice(i, i + FAIR_IMPORT_CHUNK), { onConflict: 'user_id,fair,slug' })
      if (upsertError) throw new Error(`${fair}: ${upsertError.message}`)
    }
  }
  const inserted = records.filter((r) => !known.has(String(r.slug))).length
  return { inserted, updated: records.length - inserted, without_entity: records.filter((r) => !('entity_id' in r)).length }
}
