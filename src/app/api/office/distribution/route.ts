import { NextRequest } from 'next/server'
import { officeOwnerRoute } from '@/lib/server/office-api'
import { summarizeDistribution, type OutreachMessageRow, type OutreachRow } from '@/lib/office/distribution-stats'

const MAX_ROWS = 5000

function missingTable(error: unknown) {
  const message = String((error as { message?: unknown })?.message || '').toLowerCase()
  return message.includes('distribution_outreach') && (message.includes('does not exist') || message.includes('schema cache'))
}

/**
 * Numeri dell'Agente Distribuzione (riquadro in Ufficio → Squadra) e cio' che
 * gli impedisce di partire. Sola lettura, solo titolare.
 */
export async function GET(request: NextRequest) {
  return officeOwnerRoute(request, async ({ admin, userId }) => {
    const [outreach, messages, agent] = await Promise.all([
      admin.from('distribution_outreach').select('status,step,stop_reason,updated_at').eq('user_id', userId).limit(MAX_ROWS),
      admin.from('distribution_outreach_messages').select('status,step,sent_at,error,updated_at,created_at').eq('user_id', userId).limit(MAX_ROWS),
      admin.from('office_agents').select('enabled,settings').eq('user_id', userId).eq('id', 'distribution').maybeSingle(),
    ])
    const tablesMissing = missingTable(outreach.error) || missingTable(messages.error)
    if (!tablesMissing && (outreach.error || messages.error)) throw outreach.error || messages.error

    const settings = (agent.data?.settings || {}) as { autopilot?: unknown }
    const stats = summarizeDistribution({
      outreach: tablesMissing ? [] : ((outreach.data || []) as OutreachRow[]),
      messages: tablesMissing ? [] : ((messages.data || []) as OutreachMessageRow[]),
      agentEnabled: agent.data ? agent.data.enabled === true : null,
      autopilot: settings.autopilot === true,
      sendEnabled: String(process.env.DISTRIBUTION_SEND_ENABLED || '').trim().toLowerCase() === 'true',
      schedulerEnabled: String(process.env.AUTOMATION_SCHEDULER_ENABLED || '').trim().toLowerCase() === 'true',
      schedulerJobs: process.env.AUTOMATION_SCHEDULER_JOBS?.trim() || null,
      tablesMissing,
    })
    return Response.json({
      ...stats,
      from_email: process.env.DISTRIBUTION_FROM_EMAIL || 'info@speaqi.com',
      daily_cap: Number(process.env.DISTRIBUTION_DAILY_SEND_CAP) || 20,
      autopilot: settings.autopilot === true,
    })
  })
}
