import { NextRequest } from 'next/server'
import { errorMessage } from '@/lib/server/http'
import { requireWorkspaceOwner } from '@/lib/server/owner-auth'
import { giftExportRows } from '@/lib/server/gift-campaign'
import { acumbamailCsv, isGiftSegment } from '@/lib/office/gift-campaign'

/** Il CSV per Acumbamail: chi ha il codice e non ha ancora ricevuto l'email (`?all=1` anche gli inviati, `?categoria=` un gruppo solo). */
export async function GET(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error
  try {
    const params = request.nextUrl.searchParams
    const requested = params.get('categoria')
    if (requested && !isGiftSegment(requested)) return Response.json({ error: 'Categoria sconosciuta' }, { status: 400 })
    const segment = requested && isGiftSegment(requested) ? requested : undefined
    const rows = await giftExportRows(auth.admin, auth.userId, undefined, { includeSent: params.get('all') === '1', segment })
    const name = segment ? `newsletter-regalo-${segment}.csv` : 'newsletter-regalo-acumbamail.csv'
    return new Response(acumbamailCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Esportazione non riuscita') }, { status: 500 })
  }
}
