import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * I numeri della Panoramica di Tourism Intelligence (`tourism_overview`,
 * `tourism_catalog_coverage`) contano tutto il catalogo: con decine di migliaia
 * di enti la query supera lo statement timeout (57014) e la pagina mostrava
 * «Operazione non completata» su ogni scheda. Qui i risultati restano in memoria
 * per utente: freschi 5 minuti, e se il ricalcolo fallisce si servono gli ultimi
 * buoni fino a 6 ore (con `stale: true`). Una richiesta alla volta per chiave.
 */

type Entry = { at: number; data: Record<string, unknown> }

const FRESH_MS = 5 * 60_000
const STALE_MS = 6 * 60 * 60_000
const cache = new Map<string, Entry>()
const inflight = new Map<string, Promise<Record<string, unknown>>>()

export async function cachedCatalogStats(
  sb: SupabaseClient,
  rpc: 'tourism_overview' | 'tourism_catalog_coverage',
  userId: string,
  fresh = false,
): Promise<Record<string, unknown>> {
  const key = `${userId}:${rpc}`
  const hit = cache.get(key)
  if (hit && !fresh && Date.now() - hit.at < FRESH_MS) return hit.data
  const running = inflight.get(key)
  if (running) return running
  const job = (async () => {
    const { data, error } = await sb.rpc(rpc)
    if (error) {
      if (hit && Date.now() - hit.at < STALE_MS) return { ...hit.data, stale: true, stale_at: new Date(hit.at).toISOString() }
      throw error
    }
    const value = (data || {}) as Record<string, unknown>
    cache.set(key, { at: Date.now(), data: value })
    return value
  })()
  inflight.set(key, job)
  try {
    return await job
  } finally {
    inflight.delete(key)
  }
}

/** Dopo un import o una modifica in blocco i numeri vanno ricalcolati. */
export function forgetCatalogStats(userId: string) {
  for (const key of cache.keys()) if (key.startsWith(`${userId}:`)) cache.delete(key)
}
