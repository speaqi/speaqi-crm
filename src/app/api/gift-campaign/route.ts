import { NextRequest } from 'next/server'
import { errorMessage } from '@/lib/server/http'
import { requireWorkspaceOwner } from '@/lib/server/owner-auth'
import { assignGiftCodes, buildGiftAudience, giftStats, markGiftSent } from '@/lib/server/gift-campaign'

/**
 * Marketing → Newsletter regalo (solo titolare): numeri e risposte (GET); prepara l'elenco,
 * assegna i codici del lotto Speaqi, segna inviata dopo Acumbamail (POST `action`).
 */
function tableMissing(error: unknown) {
  const e = error as { code?: string; message?: string }
  return e?.code === '42P01' || e?.code === 'PGRST205' || /gift_campaign.*(does not exist|schema cache)/.test(e?.message || '')
}

export async function GET(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error
  try {
    return Response.json(await giftStats(auth.admin, auth.userId))
  } catch (error) {
    if (tableMissing(error)) return Response.json({ error: 'Manca la migration 20261220120000_gift_campaign.sql' }, { status: 503 })
    return Response.json({ error: errorMessage(error, 'Lettura non riuscita') }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error
  const body = await request.json().catch(() => ({}))
  try {
    if (body.action === 'build') return Response.json(await buildGiftAudience(auth.admin, auth.userId))
    if (body.action === 'codes') {
      const csv = String(body.csv || '')
      if (!csv.trim() || csv.length > 2_000_000) return Response.json({ error: 'Incolla o carica il CSV dei codici (al massimo 2 MB).' }, { status: 400 })
      return Response.json(await assignGiftCodes(auth.admin, auth.userId, csv))
    }
    if (body.action === 'mark_sent') {
      const emails = Array.isArray(body.emails) ? body.emails.filter((e: unknown): e is string => typeof e === 'string').slice(0, 20_000) : undefined
      return Response.json(await markGiftSent(auth.admin, auth.userId, undefined, emails?.length ? emails : undefined))
    }
    return Response.json({ error: 'Azione sconosciuta' }, { status: 400 })
  } catch (error) {
    if (tableMissing(error)) return Response.json({ error: 'Manca la migration 20261220120000_gift_campaign.sql' }, { status: 503 })
    return Response.json({ error: errorMessage(error, 'Operazione non riuscita') }, { status: 500 })
  }
}
