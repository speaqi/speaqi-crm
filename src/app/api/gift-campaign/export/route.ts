import { NextRequest } from 'next/server'
import { errorMessage } from '@/lib/server/http'
import { requireWorkspaceOwner } from '@/lib/server/owner-auth'
import { giftExportRows } from '@/lib/server/gift-campaign'
import { acumbamailCsv } from '@/lib/office/gift-campaign'

/** Il CSV per Acumbamail: chi ha il codice e non ha ancora ricevuto l'email (`?all=1` anche gli inviati). */
export async function GET(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error
  try {
    const rows = await giftExportRows(auth.admin, auth.userId, undefined, { includeSent: request.nextUrl.searchParams.get('all') === '1' })
    return new Response(acumbamailCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="newsletter-regalo-acumbamail.csv"', 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Esportazione non riuscita') }, { status: 500 })
  }
}
