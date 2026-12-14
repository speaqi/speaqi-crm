import { NextRequest } from 'next/server'
import { errorMessage } from '@/lib/server/http'
import { requireWorkspaceOwner } from '@/lib/server/owner-auth'
import { simulateDistribution } from '@/lib/server/distribution-outreach'

/**
 * Marketing → Email ai partner → Simulazione: chi riceverebbe i prossimi primi contatti
 * dell'Agente Distribuzione e cosa leggerebbe. Sola lettura, nessun modello, nessun invio.
 */
export async function GET(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error
  try {
    const limit = Number(request.nextUrl.searchParams.get('limit')) || undefined
    return Response.json(await simulateDistribution(auth.admin, auth.userId, { limit }))
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Simulazione non riuscita') }, { status: 500 })
  }
}
