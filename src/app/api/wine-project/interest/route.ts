import { NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/server/supabase'
import { loadWineLink, recordWineInterest } from '@/lib/server/wine-interest'

/**
 * «Richiamatemi» dalla demo generica Wine (`/cantina/<token>`). Pubblico: il
 * token firmato dell'email e' l'unica credenziale e identifica la cantina, il
 * corpo non sceglie mai il contatto. I messaggi d'errore arrivano a schermo.
 */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Richiesta non valida.' }, { status: 400 })
  }

  try {
    const supabase = createServiceRoleClient()
    const link = await loadWineLink(supabase, body.token)
    if (!link) return Response.json({ error: 'Il link non è più valido. Risponda pure all’email: la richiamiamo noi.' }, { status: 404 })

    const result = await recordWineInterest(supabase, link, {
      phone: body.phone,
      window: body.window,
      note: body.note,
      name: body.name,
    })
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 })
    return Response.json({ ok: true, duplicate: result.duplicate })
  } catch (error) {
    console.error('wine-project/interest', error instanceof Error ? error.message : error)
    return Response.json({ error: 'Non siamo riusciti a salvare la richiesta. Risponda pure all’email: la richiamiamo noi.' }, { status: 500 })
  }
}
