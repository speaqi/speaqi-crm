import { ensureOfficeAgents } from '@/lib/server/office-agents/definitions'
import { createServiceRoleClient } from '@/lib/server/supabase'
import { errorMessage } from '@/lib/server/http'
import { NextRequest } from 'next/server'
import { requireAutomation } from '@/lib/server/automation-auth'
import { officeRunKey } from '@/lib/server/office-api'
import { runAgent } from '@/lib/server/office-agents'
import { officeAgentHandler } from '@/lib/server/office-agents/registry'
import { sendNotificationText } from '@/lib/server/whatsapp'
import { enqueueAgentTurn, missingWorkSchema, officeWorkEnabled } from '@/lib/server/office-work-routing'

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAutomation(request)
  if ('response' in auth) return auth.response
  const { id } = await context.params
  const handler = officeAgentHandler(id)
  if (!handler) return Response.json({ error: 'Agente non installato' }, { status: 404 })
  try { await ensureOfficeAgents(createServiceRoleClient(), auth.context.workspaceUserId) }
  catch (error) { return Response.json({ error: errorMessage(error, 'Registro non disponibile') }, { status: 500 }) }
  // L'agente Distribuzione spento o senza budget saltava il giro in silenzio:
  // la corsa risultava riuscita e nessuno se ne accorgeva per settimane.
  if (id === 'distribution') await warnIfDistributionIdle(auth.context.workspaceUserId)
  // I retry del pianificatore nello stesso minuto riusano la corsa.
  const key = officeRunKey(request) || `cron:${new Date().toISOString().slice(0, 16)}`
  // Il monitoraggio modelli usa direttamente la corsa idempotente dell’agente:
  // il registro dei lavori persistenti non include ancora questo nuovo tipo.
  if (officeWorkEnabled() && id !== 'model_watch') {
    try {
      const work = await enqueueAgentTurn(createServiceRoleClient(), auth.context.workspaceUserId, id, key)
      return Response.json({ work, outcome: 'skipped', reason: 'Incarico registrato: viene eseguito dal worker dei lavori' }, { status: 202 })
    } catch (error) {
      if (missingWorkSchema(error)) return Response.json({ outcome: 'blocked', reason: 'Aggiornamento del registro lavori in corso: il turno non è stato eseguito' })
      throw error
    }
  }
  const result = await runAgent(id, handler, { userId: auth.context.workspaceUserId, key })
  if (id === 'distribution' && result.run?.status === 'skipped_budget') {
    await sendNotificationText('*Agente Distribuzione fermo*\nBudget finito: oggi nessun primo contatto. Alza il budget in /ufficio/agenti.', { requiredChannel: 'telegram' }).catch(() => undefined)
  }
  // Una corsa finita in errore è un errore anche per il pianificatore: con 200
  // finiva in automation_job_runs come riuscita e l'avviso non partiva.
  if (result.run?.status === 'failed') {
    return Response.json({ ...result, error: result.run.error || result.error || 'Corsa dell’agente fallita' }, { status: 502 })
  }
  return Response.json(result, { status: result.error && !result.run ? 500 : 200 })
}

/** Una riga su Telegram quando il giro delle 8:10 trova l'agente spento. Non ferma mai la corsa. */
async function warnIfDistributionIdle(userId: string) {
  try {
    const { data } = await createServiceRoleClient()
      .from('office_agents')
      .select('enabled')
      .eq('user_id', userId)
      .eq('id', 'distribution')
      .maybeSingle()
    if (data && data.enabled === false) {
      await sendNotificationText(
        '*Agente Distribuzione spento*\nOggi nessuna email ai partner di Tourism Intelligence. Accendilo da /ufficio → Squadra → Distribuzione.',
        { requiredChannel: 'telegram' }
      )
    }
  } catch {
    // Un avviso che non parte non deve far fallire il giro.
  }
}
