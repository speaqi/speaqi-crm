import { randomUUID } from 'node:crypto'
import { BudgetExceeded, callModel, type AgentContext } from './office-agents'
import { errorMessage } from './http'
import { GmailRequestError, GmailSendAsError, GmailSendOutcomeError, searchGmailUnseen, sendGmailAs, simpleTextToHtml, type GmailFoundMessage } from './gmail'
import { sendProposalsToTelegram } from './office-deck-telegram'
import { sendNotificationText, sendTelegramButtons } from './whatsapp'
import { createLeadFromInput } from './lead-ops'
import { findSiteEmails } from './site-email'
import { distributionFrom } from './distribution-outreach'
import {
  GIFT_CAMPAIGN, GIFT_KIND_LABEL, GIFT_REPLY_SCHEMA, acceptGiftReply, codesFromCsv, emailDomainOf, giftReplyPrompt, isFreeMail,
  isLead, needsReply, nextRecipientStatus, replySubject, rulesKind, usableEmail, withSignature, type GiftKind, type GiftStatus,
  giftSegment, type GiftSegment,
} from '../office/gift-campaign'
import { phoneFromText } from '../office/distribution-outreach'

/**
 * Newsletter regalo (Natale 2026). Acumbamail manda le email; le risposte arrivano sulla casella
 * Gmail collegata al CRM. L'agente «Risposte newsletter» (`gift_replies`) le legge, le classifica,
 * scrive la replica e la manda su Telegram con «Approva e invia»; il job `gift-campaign` invia le
 * approvate. Chi vuole parlare diventa un contatto con una chiamata. Un «no» va fra le esclusioni.
 */

type Admin = any
export const GIFT_AGENT_ID = 'gift_replies'
const baseUrl = () => (process.env.APP_BASE_URL || 'https://crm.speaqi.com').replace(/\/+$/, '')
export const giftFrom = () => (process.env.GIFT_FROM_EMAIL || distributionFrom()).trim().toLowerCase()
export const giftSendEnabled = () => process.env.GIFT_SEND_ENABLED === 'true'
const giftDailyCap = () => {
  const value = Math.floor(Number(process.env.GIFT_DAILY_SEND_CAP))
  return Number.isFinite(value) && value >= 0 ? Math.min(value, 200) : 60
}

function checked<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw result.error
  return result.data
}

export type GiftSettings = { campaign: string; autopilot: boolean }
export function giftSettings(raw: Record<string, unknown> | null | undefined): GiftSettings {
  const s = raw || {}
  const campaign = typeof s.campaign === 'string' && /^[a-z0-9-]{3,40}$/.test(s.campaign) ? s.campaign : GIFT_CAMPAIGN
  // Pilota di default: ogni replica aspetta l'ok del titolare su Telegram.
  return { campaign, autopilot: s.autopilot === true }
}

type Recipient = { id: string; email: string; name: string | null; status: GiftStatus; sent_at: string | null; contact_id: string | null; reply_count: number; kind: string | null; city: string | null }

// ——— Pubblico, codici, invio (dalla pagina Marketing → Newsletter regalo) ———

async function suppressedEmails(admin: Admin, userId: string): Promise<Set<string>> {
  const out = new Set<string>()
  for (const table of ['commercial_suppressions', 'contacts'] as const) {
    for (let from = 0; from < 100_000; from += 1000) {
      const query = table === 'contacts'
        ? admin.from('contacts').select('email').eq('user_id', userId).not('email_unsubscribed_at', 'is', null).not('email', 'is', null)
        : admin.from('commercial_suppressions').select('email').eq('user_id', userId).not('email', 'is', null)
      const page = checked(await query.order('email').range(from, from + 999)) as Array<{ email: string | null }>
      for (const row of page || []) if (row.email) out.add(row.email.toLowerCase())
      if (!page || page.length < 1000) break
    }
  }
  return out
}

/**
 * Chi riceve la newsletter: enti e aziende italiane di Tourism Intelligence (senza strutture
 * ricettive) ed espositori italiani delle fiere, con un'email d'ufficio valida, senza chi si è
 * disiscritto. Chi c'è già non si tocca: un rilancio aggiunge solo i nuovi (ad esempio le email
 * trovate dalla lettura dei siti).
 */
export async function buildGiftAudience(admin: Admin, userId: string, campaign = GIFT_CAMPAIGN) {
  const suppressed = await suppressedEmails(admin, userId)
  const rows = new Map<string, Record<string, unknown>>()
  for (let from = 0; from < 60_000; from += 1000) {
    const page = checked(await admin.from('tourism_entities').select('id,name,type_code,email,website,details')
      .eq('user_id', userId).eq('country_code', 'IT').eq('kind', 'organization').neq('type_code', 'accommodation')
      .not('email', 'is', null).or('disabled.is.null,disabled.eq.false').order('id').range(from, from + 999)) as any[]
    for (const e of page || []) {
      const email = usableEmail(e.email)
      if (!email || suppressed.has(email) || rows.has(email)) continue
      rows.set(email, { user_id: userId, campaign, email, name: e.name, kind: e.type_code, city: e.details?.hq_city || null, website: e.website, source: 'tourism', entity_id: e.id })
    }
    if (!page || page.length < 1000) break
  }
  for (let from = 0; from < 60_000; from += 1000) {
    const page = checked(await admin.from('trade_fair_exhibitors').select('id,name,organization_type,category,email,website,city,country,fair,entity_id')
      .eq('user_id', userId).not('email', 'is', null).order('id').range(from, from + 999)) as any[]
    for (const f of page || []) {
      if (!['IT', 'ITALIA', 'ITALY'].includes(String(f.country || '').toUpperCase())) continue
      const email = usableEmail(f.email)
      if (!email || suppressed.has(email) || rows.has(email)) continue
      rows.set(email, { user_id: userId, campaign, email, name: f.name, kind: f.organization_type || f.category || null, city: f.city, website: f.website, source: `fiera:${f.fair}`, exhibitor_id: f.id, entity_id: f.entity_id || null })
    }
    if (!page || page.length < 1000) break
  }
  const list = [...rows.values()]
  let inserted = 0
  for (let i = 0; i < list.length; i += 500) {
    const done = checked(await admin.from('gift_campaign_recipients').upsert(list.slice(i, i + 500), { onConflict: 'user_id,campaign,email', ignoreDuplicates: true }).select('id')) as unknown[]
    inserted += done?.length || 0
  }
  return { candidates: list.length, inserted, suppressed: suppressed.size }
}

/** I codici del lotto Speaqi (CSV scaricato o incollato) a chi non ne ha ancora uno, prima gli enti del turismo. */
export async function assignGiftCodes(admin: Admin, userId: string, csv: string, campaign = GIFT_CAMPAIGN) {
  const codes = codesFromCsv(csv)
  if (!codes.length) return { codes: 0, assigned: 0, without_code: 0, error: 'Nessun codice riconosciuto nel testo.' }
  const used = new Set<string>()
  for (let from = 0; from < 20_000; from += 1000) {
    const page = checked(await admin.from('gift_campaign_recipients').select('gift_code').eq('user_id', userId).eq('campaign', campaign)
      .not('gift_code', 'is', null).order('gift_code').range(from, from + 999)) as Array<{ gift_code: string }>
    for (const row of page || []) used.add(row.gift_code)
    if (!page || page.length < 1000) break
  }
  const free = codes.filter((c) => !used.has(c.code))
  const waiting = checked(await admin.from('gift_campaign_recipients').select('id,source').eq('user_id', userId).eq('campaign', campaign)
    .is('gift_code', null).eq('status', 'ready').order('source', { ascending: false }).order('created_at').limit(Math.max(1, free.length))) as Array<{ id: string }>
  let assigned = 0
  for (let i = 0; i < Math.min(free.length, waiting.length); i++) {
    const done = checked(await admin.from('gift_campaign_recipients').update({ gift_code: free[i].code, gift_link: free[i].link, updated_at: new Date().toISOString() })
      .eq('id', waiting[i].id).is('gift_code', null).select('id')) as unknown[]
    if (done?.length) assigned++
  }
  const { count } = await admin.from('gift_campaign_recipients').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('campaign', campaign).is('gift_code', null).eq('status', 'ready')
  return { codes: codes.length, already_used: codes.length - free.length, assigned, without_code: count || 0 }
}

/** Chi è pronto per Acumbamail: ha il codice e non ha ancora ricevuto l'email. */
export async function giftExportRows(admin: Admin, userId: string, campaign = GIFT_CAMPAIGN, options: { includeSent?: boolean; segment?: GiftSegment } = {}) {
  type Row = { email: string; name: string | null; gift_link: string | null; gift_code: string | null; segment: GiftSegment }
  type Raw = Omit<Row, 'segment'> & { entity: { type_code: string | null } | null; exhibitor: { category: string | null } | null }
  const rows: Row[] = []
  for (let from = 0; from < 20_000; from += 1000) {
    let query = admin.from('gift_campaign_recipients')
      .select('email,name,gift_link,gift_code,entity:tourism_entities(type_code),exhibitor:trade_fair_exhibitors(category)')
      .eq('user_id', userId).eq('campaign', campaign).not('gift_code', 'is', null)
    query = options.includeSent ? query.in('status', ['ready', 'sent']) : query.eq('status', 'ready')
    const page = checked(await query.order('email').range(from, from + 999)) as unknown as Raw[]
    for (const r of page || []) {
      const segment = giftSegment(r.entity?.type_code || r.exhibitor?.category)
      if (!options.segment || options.segment === segment) rows.push({ email: r.email, name: r.name, gift_link: r.gift_link, gift_code: r.gift_code, segment })
    }
    if (!page || page.length < 1000) break
  }
  return rows
}

/** Dopo l'invio da Acumbamail: chi l'ha ricevuta (tutti quelli col codice, o solo le email indicate). */
export async function markGiftSent(admin: Admin, userId: string, campaign = GIFT_CAMPAIGN, emails?: string[]) {
  const at = new Date().toISOString()
  let marked = 0
  if (emails?.length) {
    const clean = [...new Set(emails.map((e) => usableEmail(e)).filter(Boolean) as string[])]
    for (let i = 0; i < clean.length; i += 500) {
      const done = checked(await admin.from('gift_campaign_recipients').update({ status: 'sent', sent_at: at, updated_at: at })
        .eq('user_id', userId).eq('campaign', campaign).eq('status', 'ready').not('gift_code', 'is', null).in('email', clean.slice(i, i + 500)).select('id')) as unknown[]
      marked += done?.length || 0
    }
  } else {
    const done = checked(await admin.from('gift_campaign_recipients').update({ status: 'sent', sent_at: at, updated_at: at })
      .eq('user_id', userId).eq('campaign', campaign).eq('status', 'ready').not('gift_code', 'is', null).select('id')) as unknown[]
    marked = done?.length || 0
  }
  return { marked }
}

export async function giftStats(admin: Admin, userId: string, campaign = GIFT_CAMPAIGN) {
  const statuses: GiftStatus[] = ['ready', 'sent', 'replied', 'call', 'not_interested', 'unsubscribed', 'bounced']
  const counts: Record<string, number> = {}
  await Promise.all(statuses.map(async (status) => {
    const { count, error } = await admin.from('gift_campaign_recipients').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('campaign', campaign).eq('status', status)
    if (error) throw error
    counts[status] = count || 0
  }))
  const { count: withoutCode } = await admin.from('gift_campaign_recipients').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('campaign', campaign).eq('status', 'ready').is('gift_code', null)
  const { count: toApprove } = await admin.from('gift_campaign_messages').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'pending')
  const recent = checked(await admin.from('gift_campaign_messages').select('id,kind,status,inbound_from,inbound_subject,inbound_text,inbound_at,phone,reply_text,error, recipient:gift_campaign_recipients(name,email)')
    .eq('user_id', userId).order('created_at', { ascending: false }).limit(50)) as any[]
  const { data: agent } = await admin.from('office_agents').select('enabled,settings').eq('id', GIFT_AGENT_ID).eq('user_id', userId).maybeSingle()
  return {
    campaign, counts, without_code: withoutCode || 0, to_approve: toApprove || 0, recent: recent || [],
    agent: agent ? { enabled: !!agent.enabled, autopilot: giftSettings(agent.settings).autopilot } : null,
    send_enabled: giftSendEnabled(), from: giftFrom(),
  }
}

// ——— Risposte (agente, ogni 15 minuti) ———

async function loadSentRecipients(admin: Admin, userId: string, campaign: string) {
  const out: Recipient[] = []
  for (let from = 0; from < 20_000; from += 1000) {
    const page = checked(await admin.from('gift_campaign_recipients').select('id,email,name,status,sent_at,contact_id,reply_count,kind,city')
      .eq('user_id', userId).eq('campaign', campaign).neq('status', 'ready').order('id').range(from, from + 999)) as Recipient[]
    out.push(...(page || []))
    if (!page || page.length < 1000) break
  }
  return out
}

/** A chi appartiene un messaggio: email esatta, poi dominio aziendale (se non è condiviso), poi l'indirizzo dentro un ritorno al mittente. */
export function matchRecipient(message: Pick<GmailFoundMessage, 'from' | 'text'>, byEmail: Map<string, Recipient>, byDomain: Map<string, Recipient | null>, bounce: boolean): Recipient | null {
  const from = String(message.from || '').toLowerCase()
  if (bounce) {
    const found = String(message.text || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []
    for (const email of found) if (byEmail.has(email)) return byEmail.get(email)!
    return null
  }
  if (byEmail.has(from)) return byEmail.get(from)!
  const domain = emailDomainOf(from)
  if (domain && !isFreeMail(domain)) return byDomain.get(domain) || null
  return null
}

type Reading = { kind: GiftKind; phone: string | null; reply: string | null; readBy: 'model' | 'rules'; problems: string[] }

async function readReply(ctx: AgentContext, recipient: Recipient, message: GmailFoundMessage, previous: string[]): Promise<Reading> {
  const rules = rulesKind({ from: message.from, subject: message.subject, text: message.text })
  const rulesPhone = phoneFromText(message.text)
  // Ritorni e risposte automatiche non costano una chiamata al modello.
  if (rules === 'bounce' || rules === 'auto_reply') return { kind: rules, phone: null, reply: null, readBy: 'rules', problems: [] }
  try {
    const response = await callModel(ctx, { model: ctx.agent.model || 'gpt-5-mini', maxOutputTokens: 1200, jsonSchema: { name: 'gift_reply', schema: GIFT_REPLY_SCHEMA as any },
      input: giftReplyPrompt({ name: recipient.name, from: message.from || recipient.email, subject: message.subject, text: message.text, previous }) })
    const accepted = acceptGiftReply(JSON.parse(response.text))
    // Un «no» scritto chiaramente vale più della lettura del modello.
    const kind = rules === 'unsubscribe' || rules === 'not_interested' ? rules : accepted.kind
    return { kind, phone: accepted.phone || rulesPhone, reply: needsReply(kind) ? accepted.reply : null, readBy: 'model', problems: accepted.problems }
  } catch (error) {
    if (error instanceof BudgetExceeded) throw error
    ctx.log(`Lettura del modello non riuscita per ${recipient.email}: ${errorMessage(error, 'errore')}`)
    return { kind: rules, phone: rulesPhone, reply: null, readBy: 'rules', problems: ['modello non disponibile'] }
  }
}

/** Il contatto nel CRM con una chiamata: chi ha già una scheda la riusa, gli altri ne ricevono una nuova. */
async function ensureLead(admin: Admin, userId: string, recipient: Recipient, input: { phone: string | null; text: string; kind: GiftKind }) {
  const note = [`Ha risposto alla newsletter di Natale (${GIFT_KIND_LABEL[input.kind]}).`, input.phone ? `Telefono: ${input.phone}` : `Email: ${recipient.email}`,
    input.text ? `Risposta: ${input.text.replace(/\s+/g, ' ').slice(0, 800)}` : ''].filter(Boolean).join('\n')
  let contactId = recipient.contact_id
  if (!contactId) {
    const existing = checked(await admin.from('contacts').select('id').eq('user_id', userId).ilike('email', recipient.email).limit(1)) as Array<{ id: string }>
    contactId = existing?.[0]?.id || null
  }
  const now = new Date().toISOString()
  if (!contactId) {
    try {
      const created = await createLeadFromInput(admin, userId, {
        name: recipient.name || recipient.email, company: recipient.name, email: recipient.email, phone: input.phone, status: 'Interested', priority: 2,
        source: 'newsletter_natale_2026', category: recipient.kind, action: 'call', next_followup_at: now, task_priority: 'high',
        task_note: `Chiamare: ${note}`, note,
      }, { legacyId: `gift:${recipient.id}`, activity: { content: note, metadata: { source: 'gift_campaign', recipient_id: recipient.id } } })
      contactId = created?.lead?.id || null
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error
      const again = checked(await admin.from('contacts').select('id').eq('user_id', userId).eq('legacy_id', `gift:${recipient.id}`).maybeSingle()) as { id: string } | null
      contactId = again?.id || null
    }
  } else {
    const task = await admin.from('tasks').insert({ user_id: userId, contact_id: contactId, type: 'call', title: `Chiamare ${recipient.name || recipient.email}`.slice(0, 200),
      note, due_date: now, priority: 'high', status: 'pending', idempotency_key: `gift-reply:${recipient.id}` })
    if (task.error && (task.error as { code?: string }).code !== '23505') throw task.error
    await admin.from('activities').insert({ user_id: userId, contact_id: contactId, type: 'email_received', content: note, metadata: { source: 'gift_campaign', recipient_id: recipient.id } })
    await admin.from('contacts').update({ next_action_at: now, next_followup_at: now }).eq('id', contactId)
  }
  if (contactId && contactId !== recipient.contact_id) await admin.from('gift_campaign_recipients').update({ contact_id: contactId }).eq('id', recipient.id)
  return contactId
}

async function suppress(admin: Admin, userId: string, recipient: Recipient, kind: GiftKind) {
  const at = new Date().toISOString()
  await admin.from('commercial_suppressions').upsert({ user_id: userId, structure_key: `email:${recipient.email}`, email: recipient.email,
    reason: kind === 'unsubscribe' ? 'unsubscribe' : kind === 'bounce' ? 'hard_bounce' : 'not_interested', source: 'gift_campaign' }, { onConflict: 'user_id,structure_key' })
  if (kind === 'unsubscribe') await admin.from('contacts').update({ email_unsubscribed_at: at }).eq('user_id', userId).ilike('email', recipient.email).is('email_unsubscribed_at', null)
}

export type GiftReplyReport = { listed: number; read: number; matched: number; proposals: number; leads: number; stopped: number; bounced: number; errors: string[] }

export async function checkGiftReplies(admin: Admin, ctx: AgentContext, now = new Date()): Promise<GiftReplyReport> {
  const userId = ctx.agent.user_id
  const settings = giftSettings(ctx.agent.settings as Record<string, unknown>)
  const report: GiftReplyReport = { listed: 0, read: 0, matched: 0, proposals: 0, leads: 0, stopped: 0, bounced: 0, errors: [] }
  const recipients = await loadSentRecipients(admin, userId, settings.campaign)
  if (!recipients.length) { ctx.log('Nessun destinatario segnato come «inviato»: niente da leggere.'); return report }
  const byEmail = new Map(recipients.map((r) => [r.email, r]))
  const byDomain = new Map<string, Recipient | null>()
  for (const r of recipients) {
    const domain = emailDomainOf(r.email)
    if (!domain || isFreeMail(domain)) continue
    byDomain.set(domain, byDomain.has(domain) ? null : r) // un dominio con due destinatari non si attribuisce a nessuno dei due
  }
  const firstSent = recipients.map((r) => r.sent_at).filter(Boolean).sort()[0] as string | undefined
  const after = Math.floor(Date.parse(firstSent || now.toISOString()) / 1000) - 3600
  const own = new Set([giftFrom(), distributionFrom()])
  const found = await searchGmailUnseen(admin, userId, `after:${after} -in:sent -in:drafts -in:chats`, {
    list: 200, fetch: 25,
    seen: async (ids) => {
      const rows = checked(await admin.from('gift_campaign_inbox_seen').select('gmail_id').eq('user_id', userId).in('gmail_id', ids)) as Array<{ gmail_id: string }>
      return new Set((rows || []).map((r) => r.gmail_id))
    },
  })
  report.listed = found.listed
  const outputIds: string[] = []
  for (const message of found.messages.sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt))) {
    report.read++
    const markSeen = (matched: boolean) => admin.from('gift_campaign_inbox_seen').upsert({ user_id: userId, gmail_id: message.id, matched }, { onConflict: 'user_id,gmail_id' })
    try {
      const fromAddress = String(message.from || '').toLowerCase()
      if (message.sent || own.has(fromAddress)) { await markSeen(false); continue }
      const bounce = rulesKind({ from: message.from, subject: message.subject, text: '' }) === 'bounce'
      const recipient = matchRecipient(message, byEmail, byDomain, bounce)
      if (!recipient || (recipient.sent_at && Date.parse(message.sentAt) < Date.parse(recipient.sent_at) - 3600_000)) { await markSeen(false); continue }
      report.matched++
      const previousRows = checked(await admin.from('gift_campaign_messages').select('inbound_text,reply_text').eq('recipient_id', recipient.id).order('created_at').limit(4)) as Array<{ inbound_text: string | null; reply_text: string | null }>
      const previous = (previousRows || []).map((p) => `Loro: ${String(p.inbound_text || '').slice(0, 600)}${p.reply_text ? `\nNoi: ${p.reply_text.slice(0, 600)}` : ''}`)
      const reading = await readReply(ctx, recipient, message, previous)
      const status = nextRecipientStatus(recipient.status, reading.kind)
      const at = now.toISOString()
      const replyTo = reading.kind === 'bounce' ? null : message.from
      const willReply = needsReply(reading.kind) && !!reading.reply && !!replyTo && !['unsubscribed', 'not_interested', 'bounced'].includes(status)
      const inserted = await admin.from('gift_campaign_messages').insert({
        user_id: userId, recipient_id: recipient.id, inbound_gmail_id: message.id, inbound_thread_id: message.threadId, inbound_rfc_id: message.rfcMessageId || null,
        inbound_from: replyTo, inbound_subject: message.subject, inbound_text: message.text.slice(0, 8000), inbound_at: message.sentAt,
        kind: reading.kind, phone: reading.phone, read_by: reading.readBy,
        reply_subject: willReply ? replySubject(message.subject) : null, reply_text: willReply ? reading.reply : null,
        status: willReply ? (settings.autopilot ? 'approved' : 'pending') : 'no_reply', approved_at: willReply && settings.autopilot ? at : null,
        error: reading.problems.length ? `Replica non scritta: ${reading.problems.join(', ')}` : null,
      }).select('id').single()
      if (inserted.error) {
        if ((inserted.error as { code?: string }).code === '23505') { await markSeen(true); continue }
        throw inserted.error
      }
      const messageId = inserted.data.id as string
      await admin.from('gift_campaign_recipients').update({ status, last_reply_at: reading.kind === 'auto_reply' ? undefined : at,
        reply_count: recipient.reply_count + (reading.kind === 'auto_reply' ? 0 : 1), updated_at: at }).eq('id', recipient.id)
      recipient.status = status
      recipient.reply_count += reading.kind === 'auto_reply' ? 0 : 1
      if (reading.kind === 'unsubscribe' || reading.kind === 'not_interested' || reading.kind === 'bounce') {
        await suppress(admin, userId, recipient, reading.kind)
        if (reading.kind === 'bounce') report.bounced++
        else report.stopped++
      }
      let contactId: string | null = recipient.contact_id
      if (isLead(reading.kind)) {
        contactId = await ensureLead(admin, userId, recipient, { phone: reading.phone, text: message.text, kind: reading.kind })
          .catch((e) => { report.errors.push(`${recipient.email}: contatto non creato (${errorMessage(e, 'errore')})`); return null })
        recipient.contact_id = contactId
        report.leads++
      }
      if (willReply && !settings.autopilot) {
        const outputId = await ctx.addOutput({ kind: 'draft_email', key: `gift:${messageId}`,
          title: `${GIFT_KIND_LABEL[reading.kind]}: ${recipient.name || recipient.email}`.slice(0, 200),
          body: { action: 'gift_reply', message_id: messageId, recipient_id: recipient.id, to: replyTo, subject: replySubject(message.subject),
            inbound: message.text.replace(/\s+/g, ' ').slice(0, 700), text: reading.reply, phone: reading.phone },
          target_table: 'gift_campaign_messages', target_id: messageId })
        await admin.from('gift_campaign_messages').update({ output_id: outputId }).eq('id', messageId)
        outputIds.push(outputId)
        report.proposals++
      }
      // Avvisi su Telegram: chi va chiamato subito, chi ha risposto senza replica pronta, chi si è tolto.
      if (reading.kind === 'wants_call' || (needsReply(reading.kind) && !willReply) || reading.kind === 'unsubscribe' || reading.kind === 'not_interested') {
        const lines = [`*${GIFT_KIND_LABEL[reading.kind]}: ${recipient.name || recipient.email}*`, message.from || recipient.email,
          message.text.replace(/\s+/g, ' ').slice(0, 500),
          reading.kind === 'wants_call' ? (reading.phone ? `📞 Da chiamare: ${reading.phone}` : '📞 Da chiamare: il numero non c’è, la replica lo chiede.') : '',
          needsReply(reading.kind) && !willReply ? `Replica non scritta (${reading.problems.join(', ') || 'manca il mittente'}): rispondi tu da Gmail.` : ''].filter(Boolean).join('\n')
        const buttons = [[...(contactId ? [{ text: 'Apri il contatto', url: `${baseUrl()}/contacts/${contactId}` }] : []),
          ...(message.threadId ? [{ text: 'Apri in Gmail', url: `https://mail.google.com/mail/u/0/#all/${message.threadId}` }] : [])]]
        if (buttons[0].length) await sendTelegramButtons(lines, buttons).catch(() => undefined)
        else await sendNotificationText(lines, { requiredChannel: 'telegram' }).catch(() => undefined)
      }
      await markSeen(true)
    } catch (error) {
      if (error instanceof BudgetExceeded) { report.errors.push('Budget del giorno finito: le altre risposte al prossimo giro.'); break }
      report.errors.push(`${message.from || message.id}: ${errorMessage(error, 'lettura non riuscita')}`)
    }
  }
  if (outputIds.length) await sendProposalsToTelegram(admin, userId, outputIds).catch((e) => report.errors.push(`Telegram: ${errorMessage(e, 'errore')}`))
  return report
}

// ——— Decisione (Ufficio o Telegram) ———

export async function decideGiftReplyOutput(admin: Admin, userId: string, outputId: string, status: 'approved' | 'rejected') {
  const output = checked(await admin.from('office_agent_outputs').select('id,agent_id,status,body').eq('id', outputId).eq('user_id', userId)
    .eq('agent_id', GIFT_AGENT_ID).eq('body->>action', 'gift_reply').maybeSingle()) as { id: string; agent_id: string; status: string; body: any } | null
  if (!output || output.body?.action !== 'gift_reply') return null
  if (output.status !== 'pending') return { error: 'Questa replica è già stata decisa. Aggiorna la pagina.', status: 409 }
  const now = new Date().toISOString()
  const done = checked(await admin.from('office_agent_outputs').update({ status, decided_at: now }).eq('id', outputId).eq('user_id', userId)
    .eq('status', 'pending').select('*')) as unknown[]
  if (!done?.length) return { error: 'Questa replica è già stata decisa. Aggiorna la pagina.', status: 409 }
  const messageId = String(output.body.message_id)
  if (status === 'approved') {
    const updated = checked(await admin.from('gift_campaign_messages').update({ status: 'approved', approved_at: now, updated_at: now })
      .eq('id', messageId).eq('user_id', userId).eq('status', 'pending').select('id')) as unknown[]
    if (!updated?.length) return { output: done[0], notice: 'Decisa, ma la replica non era più in attesa: non parte.' }
    return { output: done[0], notice: `Approvata: parte entro un quarto d’ora a ${output.body.to}.` }
  }
  checked(await admin.from('gift_campaign_messages').update({ status: 'rejected', updated_at: now }).eq('id', messageId).eq('user_id', userId).eq('status', 'pending'))
  return { output: done[0], notice: 'Non parte: rispondi tu da Gmail, se serve.' }
}

// ——— Invio delle repliche approvate (job `gift-campaign`) ———

export type GiftSendReport = { sent: number; failed: number; disabled: boolean; cap_reached: boolean; details: string[] }

export async function sendApprovedGiftReplies(admin: Admin, userId: string, options: { limit?: number; dryRun?: boolean; now?: Date } = {}): Promise<GiftSendReport> {
  const now = options.now || new Date()
  const report: GiftSendReport = { sent: 0, failed: 0, disabled: !giftSendEnabled(), cap_reached: false, details: [] }
  const queue = checked(await admin.from('gift_campaign_messages').select('id,recipient_id,inbound_from,inbound_thread_id,inbound_rfc_id,reply_subject,reply_text,status')
    .eq('user_id', userId).eq('status', 'approved').order('approved_at').limit(20)) as Array<{ id: string; recipient_id: string; inbound_from: string | null; inbound_thread_id: string | null; inbound_rfc_id: string | null; reply_subject: string | null; reply_text: string | null }>
  if (!queue?.length) return report
  const dayStart = new Date(now.getTime() - 24 * 3600_000).toISOString()
  const { count: sentToday } = await admin.from('gift_campaign_messages').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'sent').gte('sent_at', dayStart)
  let budget = giftDailyCap() - (sentToday || 0)
  const limit = Math.max(1, Math.min(20, options.limit || 10))
  for (const message of queue) {
    if (report.sent >= limit) break
    if (budget <= 0) { report.cap_reached = true; break }
    const to = usableEmail(message.inbound_from)
    if (!to || !message.reply_text) {
      if (!options.dryRun) await admin.from('gift_campaign_messages').update({ status: 'skipped', error: 'Destinatario o testo mancante', updated_at: now.toISOString() }).eq('id', message.id).eq('status', 'approved')
      continue
    }
    if (report.disabled || options.dryRun) { report.details.push(`Partirebbe: ${to}`); continue }
    // Si prende la riga prima di inviare: due giri insieme non mandano due volte.
    const claimed = checked(await admin.from('gift_campaign_messages').update({ status: 'unknown', updated_at: now.toISOString() })
      .eq('id', message.id).eq('status', 'approved').select('id')) as unknown[]
    if (!claimed?.length) continue
    const text = withSignature(message.reply_text)
    try {
      const sent = await sendGmailAs(admin, userId, { from: giftFrom(), fromName: 'Massimo Morgante · Speaqi', to, subject: message.reply_subject || replySubject(null),
        text, html: simpleTextToHtml(text), messageIdHeader: `<${randomUUID()}@speaqi.com>`, threadId: message.inbound_thread_id, inReplyTo: message.inbound_rfc_id })
      const at = new Date().toISOString()
      await admin.from('gift_campaign_messages').update({ status: 'sent', sent_at: at, gmail_message_id: sent.message_id, error: null, updated_at: at }).eq('id', message.id)
      report.sent++
      budget--
      report.details.push(`Inviata a ${to}`)
    } catch (error) {
      report.failed++
      const uncertain = error instanceof GmailSendOutcomeError
      const textError = errorMessage(error, 'Invio non riuscito')
      await admin.from('gift_campaign_messages').update({ status: uncertain ? 'unknown' : 'failed', error: textError.slice(0, 1000), updated_at: new Date().toISOString() }).eq('id', message.id)
      report.details.push(`${uncertain ? 'Esito incerto' : 'Non partita'}: ${to}: ${textError}`)
      if (error instanceof GmailSendAsError || (error instanceof GmailRequestError && error.status === 401)) {
        await sendNotificationText(`*Risposte newsletter: invio fermo*\n${textError}`, { requiredChannel: 'telegram' }).catch(() => undefined)
        break
      }
    }
  }
  return report
}

// ——— Email d'ufficio lette dai siti (job `email-enrichment`) ———

export function siteDomain(website: string | null | undefined): string | null {
  const raw = String(website || '').trim()
  if (!raw) return null
  try {
    const host = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase().replace(/^www\./, '')
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null
    if (/(facebook|instagram|linkedin|google|tripadvisor|booking|wikipedia|youtube|twitter|x)\.com$|\.(gov|edu)$/.test(host)) return null
    return host
  } catch { return null }
}

async function attemptedIds(admin: Admin, userId: string, target: 'entity' | 'exhibitor') {
  const out = new Set<string>()
  for (let from = 0; from < 50_000; from += 1000) {
    const page = checked(await admin.from('email_enrichment_attempts').select('target_id').eq('user_id', userId).eq('target', target).order('target_id').range(from, from + 999)) as Array<{ target_id: string }>
    for (const row of page || []) out.add(row.target_id)
    if (!page || page.length < 1000) break
  }
  return out
}

export type EnrichmentReport = { checked: number; found: number; added_to_campaign: number; errors: number; remaining_hint: string }

/**
 * Per gli enti italiani di Tourism Intelligence e gli espositori italiani senza email ma con un
 * sito: si legge la casella d'ufficio sul sito (home e due pagine di contatti) e si scrive solo
 * dove l'email manca. Un tentativo per ente, ricordato: non si rilegge lo stesso sito.
 * Scrivere l'email su un ente lo porta «da rivedere» (regola del catalogo, `tourism_entity_guard`).
 */
export async function enrichSiteEmails(admin: Admin, userId: string, options: { limit?: number; campaign?: string } = {}): Promise<EnrichmentReport> {
  const limit = Math.max(1, Math.min(60, options.limit || 24))
  const report: EnrichmentReport = { checked: 0, found: 0, added_to_campaign: 0, errors: 0, remaining_hint: '' }
  const targets: Array<{ target: 'entity' | 'exhibitor'; id: string; domain: string; row: any }> = []
  const doneEntities = await attemptedIds(admin, userId, 'entity')
  for (let from = 0; from < 60_000 && targets.length < limit; from += 1000) {
    const page = checked(await admin.from('tourism_entities').select('id,name,type_code,website,details')
      .eq('user_id', userId).eq('country_code', 'IT').eq('kind', 'organization').neq('type_code', 'accommodation')
      .is('email', null).not('website', 'is', null).or('disabled.is.null,disabled.eq.false').order('id').range(from, from + 999)) as any[]
    for (const e of page || []) {
      if (targets.length >= limit) break
      if (doneEntities.has(e.id)) continue
      const domain = siteDomain(e.website)
      if (domain) targets.push({ target: 'entity', id: e.id, domain, row: e })
      else await admin.from('email_enrichment_attempts').upsert({ user_id: userId, target: 'entity', target_id: e.id, error: 'sito non leggibile' }, { onConflict: 'user_id,target,target_id' })
    }
    if (!page || page.length < 1000) break
  }
  if (targets.length < limit) {
    const doneExhibitors = await attemptedIds(admin, userId, 'exhibitor')
    for (let from = 0; from < 60_000 && targets.length < limit; from += 1000) {
      const page = checked(await admin.from('trade_fair_exhibitors').select('id,name,organization_type,category,website,city,country,fair,entity_id')
        .eq('user_id', userId).is('email', null).not('website', 'is', null).order('id').range(from, from + 999)) as any[]
      for (const f of page || []) {
        if (targets.length >= limit) break
        if (!['IT', 'ITALIA', 'ITALY'].includes(String(f.country || '').toUpperCase()) || doneExhibitors.has(f.id)) continue
        const domain = siteDomain(f.website)
        if (domain) targets.push({ target: 'exhibitor', id: f.id, domain, row: f })
      }
      if (!page || page.length < 1000) break
    }
  }
  if (!targets.length) { report.remaining_hint = 'Nessun sito da leggere: tutti già provati.'; return report }
  const results = await findSiteEmails([...new Set(targets.map((t) => t.domain))], 4)
  const suppressed = await suppressedEmails(admin, userId)
  const campaign = options.campaign || GIFT_CAMPAIGN
  for (const t of targets) {
    report.checked++
    const result = results[t.domain] || { email: null, error: 'non letto' }
    const email = usableEmail(result.email)
    await admin.from('email_enrichment_attempts').upsert({ user_id: userId, target: t.target, target_id: t.id, checked_at: new Date().toISOString(),
      email, error: email ? null : (result.error || 'nessuna email sul sito') }, { onConflict: 'user_id,target,target_id' })
    if (!email) { if (result.error) report.errors++; continue }
    const table = t.target === 'entity' ? 'tourism_entities' : 'trade_fair_exhibitors'
    const updated = await admin.from(table).update({ email }).eq('id', t.id).eq('user_id', userId).is('email', null).select('id')
    if (updated.error || !updated.data?.length) continue
    report.found++
    if (suppressed.has(email)) continue
    const added = await admin.from('gift_campaign_recipients').upsert({ user_id: userId, campaign, email, name: t.row.name,
      kind: t.row.type_code || t.row.organization_type || t.row.category || null, city: t.row.details?.hq_city || t.row.city || null, website: t.row.website,
      source: t.target === 'entity' ? 'tourism:sito' : `fiera:${t.row.fair}:sito`, ...(t.target === 'entity' ? { entity_id: t.id } : { exhibitor_id: t.id, entity_id: t.row.entity_id || null }) },
    { onConflict: 'user_id,campaign,email', ignoreDuplicates: true }).select('id')
    if (!added.error && added.data?.length) report.added_to_campaign++
  }
  return report
}
