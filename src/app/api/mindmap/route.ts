import { NextRequest } from 'next/server'
import { errorMessage } from '@/lib/server/http'
import { requireWorkspaceOwner } from '@/lib/server/owner-auth'
import { normalizeMindmap, seedMindmap } from '@/lib/mindmap'

/**
 * Mappa mentale del titolare (/mindmap). Un documento per proprietario.
 * Senza riga si parte dai progetti di partenza (`seedMindmap`).
 * Scritture dal service role, sempre filtrate per `user_id`.
 */

function isMissingTable(error: { code?: string; message?: string } | null) {
  if (!error) return false
  const message = error.message || ''
  return error.code === '42P01' || error.code === 'PGRST205' || (/mind_maps/.test(message) && /does not exist|schema cache/.test(message))
}

export async function GET(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error

  const { data, error } = await auth.admin
    .from('mind_maps')
    .select('nodes,version,updated_at')
    .eq('user_id', auth.userId)
    .maybeSingle()

  if (isMissingTable(error)) return Response.json({ nodes: seedMindmap(), version: 0, unavailable: true })
  if (error) return Response.json({ error: errorMessage(error, 'Impossibile caricare la mappa') }, { status: 500 })
  if (!data) return Response.json({ nodes: seedMindmap(), version: 0, unavailable: false })

  const parsed = normalizeMindmap(data.nodes)
  return Response.json({
    nodes: 'error' in parsed ? seedMindmap() : parsed.nodes,
    version: data.version,
    updatedAt: data.updated_at,
    unavailable: false,
  })
}

/** Salva tutta la mappa. `version` è quella letta: se nel frattempo è cambiata, 409. */
export async function PUT(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error

  try {
    const body = (await request.json()) as { nodes?: unknown; version?: unknown }
    const parsed = normalizeMindmap(body.nodes)
    if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 })
    const version = Number(body.version)
    if (!Number.isInteger(version) || version < 0) return Response.json({ error: 'Versione mancante' }, { status: 400 })
    const now = new Date().toISOString()

    if (version === 0) {
      // Prima scrittura: se la riga c'è già (altra scheda), il vincolo la rifiuta.
      const { data, error } = await auth.admin
        .from('mind_maps')
        .insert({ user_id: auth.userId, nodes: parsed.nodes, version: 1, updated_at: now })
        .select('version,updated_at')
        .single()
      if (isMissingTable(error)) return Response.json({ error: 'Applica prima la migration mind_maps.' }, { status: 503 })
      if (error?.code === '23505') return Response.json({ error: 'La mappa è stata modificata altrove: ricarica.' }, { status: 409 })
      if (error) throw error
      return Response.json({ version: data.version, updatedAt: data.updated_at })
    }

    const { data, error } = await auth.admin
      .from('mind_maps')
      .update({ nodes: parsed.nodes, version: version + 1, updated_at: now })
      .eq('user_id', auth.userId)
      .eq('version', version)
      .select('version,updated_at')
      .maybeSingle()
    if (isMissingTable(error)) return Response.json({ error: 'Applica prima la migration mind_maps.' }, { status: 503 })
    if (error) throw error
    if (!data) return Response.json({ error: 'La mappa è stata modificata altrove: ricarica.' }, { status: 409 })
    return Response.json({ version: data.version, updatedAt: data.updated_at })
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Impossibile salvare la mappa') }, { status: 500 })
  }
}
