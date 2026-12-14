import { NextRequest } from 'next/server'
import { errorMessage } from '@/lib/server/http'
import { requireRouteUser } from '@/lib/server/supabase'
import { FAIR_DATASETS } from '@/lib/server/fair-datasets'
import { createFairEntities, loadFairPlan, writeFairRows } from '@/lib/server/fair-import'
import { PLAN_REPORT_HEADER, planReportRows, planSummary } from '@/lib/fair-import-plan'
import { forgetCatalogStats } from '@/lib/server/tourism-stats-cache'

/**
 * Import delle fiere BIT, FITUR, ITB e BMT dal CRM (Fiere → Altro → «Importa le fiere»),
 * con la sessione del titolare: le stesse regole di `npm run fairs:import`.
 * La pagina lo guida a passi, ognuno una richiesta breve:
 *   plan     → numeri e confronto riga per riga, nessuna scrittura
 *   entities → crea fino a 400 enti nuovi (si ripete finche' ne restano)
 *   rows     → scrive le righe di una fiera, collegate agli enti
 * Rilanciare e' sicuro: gli enti si ritrovano, stato, note e richiami restano.
 */

export const maxDuration = 300

const ENTITIES_PER_STEP = 400

export async function POST(request: NextRequest) {
  const auth = await requireRouteUser(request)
  if ('error' in auth) return auth.error
  if (!auth.isAdmin || auth.user.id !== auth.workspaceUserId) {
    return Response.json({ error: 'L\'import delle fiere lo fa solo il titolare' }, { status: 403 })
  }
  const body = (await request.json().catch(() => ({}))) as { step?: string; fair?: string }
  const datasets = FAIR_DATASETS
  try {
    const plan = await loadFairPlan(auth.supabase, datasets)
    if (body.step === 'plan') {
      return Response.json({ summary: planSummary(plan), header: PLAN_REPORT_HEADER, rows: planReportRows(plan) })
    }
    if (body.step === 'entities') {
      const before = plan.toCreate.length
      const result = await createFairEntities(auth.supabase, plan, ENTITIES_PER_STEP)
      if (result.created) forgetCatalogStats(auth.user.id)
      return Response.json({ ...result, remaining_before: before, remaining_after: before - result.processed })
    }
    if (body.step === 'rows') {
      const dataset = datasets.find((d) => d.fair === body.fair)
      if (!dataset) return Response.json({ error: 'Fiera non valida' }, { status: 400 })
      return Response.json({ fair: dataset.fair, ...(await writeFairRows(auth.supabase, plan, dataset.fair, auth.workspaceUserId)) })
    }
    return Response.json({ error: 'Passo non valido' }, { status: 400 })
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Import delle fiere non riuscito') }, { status: 500 })
  }
}
