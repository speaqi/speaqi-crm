import { createActivities, ensurePipelineStages, syncPendingCallTask, updateContactSummary } from '@/lib/server/crm'
import { syncDealWithContactStatus } from '@/lib/server/deal-ops'
import { recordWhatsappEvent } from '@/lib/server/whatsapp-notify'
import { loadWineProjectAutomationSettings, stopWineProjectFollowups } from '@/lib/server/wine-project-automation'
import { verifyWineProjectShortLinkToken } from '@/lib/server/wine-project-campaign-token'
import { toCallableSlot } from '@/lib/sla'
import {
  cleanWineNote,
  normalizeCallWindow,
  normalizeWinePhone,
  WINE_CALL_WINDOW_LABELS,
  wineInterestNote,
  wineInterestStatus,
} from '@/lib/wine-interest'

/**
 * Wine Project, demo generica. Il link dell'email (`/cantina/<token>`) e' un
 * token firmato per invio della sequenza: dice chi e' la cantina senza login.
 * Qui si legge il link, si registra la visita e si raccoglie «Richiamatemi».
 */

export type WineLink = {
  eventId: string
  userId: string
  contact: Record<string, any>
}

export async function loadWineLink(supabase: any, token: unknown): Promise<WineLink | null> {
  const eventId = verifyWineProjectShortLinkToken(String(token || ''))
  if (!eventId) return null
  const { data, error } = await supabase
    .from('wine_project_followup_events')
    .select('id,user_id,contact_id')
    .eq('id', eventId)
    .maybeSingle()
  if (error || !data) return null
  const { data: contact, error: contactError } = await supabase
    .from('contacts')
    .select('*')
    .eq('user_id', data.user_id)
    .eq('id', data.contact_id)
    .maybeSingle()
  if (contactError || !contact) return null
  return { eventId: data.id, userId: data.user_id, contact }
}

async function alreadyLogged(supabase: any, link: WineLink, type: string) {
  const { data, error } = await supabase
    .from('activities')
    .select('id')
    .eq('user_id', link.userId)
    .eq('contact_id', link.contact.id)
    .eq('type', type)
    .contains('metadata', { campaign_event_id: link.eventId })
    .limit(1)
  if (error) throw error
  return Boolean(data?.length)
}

/**
 * Apertura della demo: un'attivita' per invio (i filtri di «Chi ha reagito»
 * leggono `landing_clicked`) e il contatore dei click. Non lancia mai: la
 * pagina si mostra anche se la scrittura non riesce.
 */
export async function recordWineLinkVisit(supabase: any, link: WineLink) {
  try {
    if (!(await alreadyLogged(supabase, link, 'landing_clicked'))) {
      await createActivities(supabase, [{
        user_id: link.userId,
        contact_id: link.contact.id,
        type: 'landing_clicked',
        content: 'Wine Project: demo generica aperta dalla campagna email.',
        metadata: { source: 'wine_generic_demo', campaign_event_id: link.eventId },
      }])
    }
    const now = new Date().toISOString()
    await supabase
      .from('contacts')
      .update({
        email_click_count: Math.max(1, Number(link.contact.email_click_count || 0)),
        last_email_click_at: now,
        updated_at: now,
      })
      .eq('user_id', link.userId)
      .eq('id', link.contact.id)
  } catch (error) {
    console.error('wine-interest: visita non registrata', error instanceof Error ? error.message : error)
  }
}

/**
 * «Richiamatemi»: la cantina entra in pipeline (Interested, priorita' massima),
 * va al collaboratore scelto in Impostazioni → Wine Project, la sequenza si
 * ferma, nasce la chiamata e parte subito l'avviso su Telegram. Ripetere la
 * richiesta dallo stesso link aggiorna telefono e nota, non raddoppia.
 */
export async function recordWineInterest(
  supabase: any,
  link: WineLink,
  input: { phone?: unknown; window?: unknown; note?: unknown; name?: unknown }
) {
  const phone = normalizeWinePhone(input.phone)
  if (input.phone && String(input.phone).trim() && !phone) {
    return { ok: false as const, error: 'Il numero di telefono non sembra valido.' }
  }
  const window = normalizeCallWindow(input.window)
  const note = cleanWineNote(input.note) || null
  const referent = cleanWineNote(input.name).slice(0, 160) || null

  const settings = await loadWineProjectAutomationSettings(supabase, link.userId)
  const contact = link.contact
  const duplicate = await alreadyLogged(supabase, link, 'demo_form_submitted')
  const callDueAt = toCallableSlot(new Date(Date.now() + 60 * 60 * 1000)).toISOString()
  const status = wineInterestStatus(contact.status)
  const responsible = settings.lead_responsible || contact.responsible || null
  const callNote = wineInterestNote({
    company: contact.company,
    name: referent || contact.name,
    phone: phone || contact.phone || null,
    window,
    note,
  })

  await ensurePipelineStages(supabase, link.userId)
  const now = new Date().toISOString()
  const { data: updated, error } = await supabase
    .from('contacts')
    .update({
      status,
      contact_scope: 'crm',
      hidden: false,
      priority: 3,
      phone: contact.phone || phone,
      responsible,
      assigned_agent: responsible || contact.assigned_agent || null,
      next_action_at: callDueAt,
      next_followup_at: callDueAt,
      last_activity_summary: callNote.slice(0, 180),
      updated_at: now,
    })
    .eq('user_id', link.userId)
    .eq('id', contact.id)
    .select('*')
    .single()
  if (error) throw error

  if (status !== contact.status) await syncDealWithContactStatus(supabase, link.userId, contact.id, status)
  const stopped = await stopWineProjectFollowups(supabase, link.userId, contact.id, 'la cantina ha chiesto di essere richiamata')
  const task = await syncPendingCallTask(supabase, link.userId, contact.id, callDueAt, {
    type: 'call',
    priority: 'high',
    note: callNote,
    overwriteNote: true,
  })

  await createActivities(supabase, [{
    user_id: link.userId,
    contact_id: contact.id,
    type: 'demo_form_submitted',
    content: duplicate ? `Richiesta di richiamata aggiornata. ${callNote}` : callNote,
    metadata: {
      source: 'wine_generic_demo',
      campaign_event_id: link.eventId,
      phone: phone || null,
      call_window: window,
      responsible,
      stopped_followups: stopped?.stopped || 0,
    },
  }])
  await updateContactSummary(supabase, contact.id, callNote, { nextFollowupAt: callDueAt, touchLastContactAt: true })

  // Una sola notifica per invio: chi corregge il numero non manda un secondo avviso.
  if (!duplicate) {
    await recordWhatsappEvent(supabase, {
      userId: link.userId,
      type: 'wine_demo_ready',
      contact: updated as any,
      detail: [
        'Vuole essere richiamata.',
        phone || contact.phone ? `Tel: ${phone || contact.phone}` : 'Telefono non lasciato.',
        `Quando: ${WINE_CALL_WINDOW_LABELS[window]}.`,
        responsible ? `Chiama: ${responsible}.` : 'Nessun collaboratore assegnato (Impostazioni → Wine Project).',
        note ? `Nota: ${note}` : null,
      ].filter(Boolean).join(' '),
      campaign: 'Wine Project',
      source: 'wine_generic_demo',
    })
  }

  return { ok: true as const, duplicate, task, responsible, call_due_at: callDueAt }
}
