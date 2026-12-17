'use client'

import { apiFetch } from '@/lib/api'
import { MIND_ROOT_ID, normalizeMindmap, type MindNode } from '@/lib/mindmap'

/** Dove la pagina della mappa tiene la copia quando la tabella `mind_maps` non c'è ancora. */
export const MINDMAP_LOCAL_KEY = 'speaqi.mindmap.local'

export type LoadedMindmap = { nodes: MindNode[]; version: number; unavailable: boolean }

export async function loadMindmap(): Promise<LoadedMindmap> {
  const data = await apiFetch<{ nodes: MindNode[]; version: number; unavailable?: boolean }>('/api/mindmap')
  let nodes = data.nodes
  if (data.unavailable) {
    try {
      const parsed = normalizeMindmap(JSON.parse(localStorage.getItem(MINDMAP_LOCAL_KEY) || 'null'))
      if (!('error' in parsed) && parsed.nodes.some((n) => n.id === MIND_ROOT_ID)) nodes = parsed.nodes
    } catch { /* copia locale illeggibile: vale la mappa di partenza */ }
  }
  return { nodes, version: data.version, unavailable: Boolean(data.unavailable) }
}

/**
 * Legge la mappa, applica una modifica e la salva. Se nel frattempo un'altra scheda l'ha
 * cambiata (409) rilegge e riprova una volta, così non si sovrascrive niente.
 */
export async function changeMindmap<T>(
  change: (nodes: MindNode[]) => { nodes: MindNode[]; result: T } | { error: string },
): Promise<{ result: T; nodes: MindNode[] } | { error: string }> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await loadMindmap()
    const outcome = change(current.nodes)
    if ('error' in outcome) return outcome
    if (current.unavailable) {
      localStorage.setItem(MINDMAP_LOCAL_KEY, JSON.stringify(outcome.nodes))
      return { result: outcome.result, nodes: outcome.nodes }
    }
    try {
      await apiFetch('/api/mindmap', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodes: outcome.nodes, version: current.version }),
      })
      return { result: outcome.result, nodes: outcome.nodes }
    } catch (error) {
      const status = (error as { status?: number }).status
      if (status === 409 && attempt === 0) continue
      return { error: error instanceof Error ? error.message : 'Mappa non salvata' }
    }
  }
  return { error: 'Mappa non salvata' }
}
