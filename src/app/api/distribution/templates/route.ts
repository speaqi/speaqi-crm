import { NextRequest } from 'next/server'
import { errorMessage } from '@/lib/server/http'
import { requireWorkspaceOwner } from '@/lib/server/owner-auth'
import {
  TEMPLATE_LANGUAGES, TEMPLATE_OFFERS, summarizeTemplateStats, validateTemplate,
  type StatsMessage, type StatsOutreach, type TemplateOffer,
} from '@/lib/office/distribution-templates'
import type { Language } from '@/lib/office/distribution-outreach'

/**
 * Marketing → Email ai partner: i testi dell'Agente Distribuzione, le loro versioni, i numeri
 * per versione e le risposte arrivate. Solo titolare; scritture dal service role filtrate per
 * `user_id`. Salvare crea una versione nuova e la rende attiva: la vecchia resta, con i suoi numeri.
 */

const MAX_ROWS = 5000
const TEMPLATE_FIELDS = 'id,offer,language,step,version,subject,body,note,active,created_at,activated_at'

function missing(error: { code?: string; message?: string } | null, table: string) {
  if (!error) return false
  const message = error.message || ''
  return error.code === '42P01' || error.code === 'PGRST205' || error.code === '42703'
    || (message.includes(table) && /does not exist|schema cache/.test(message))
}

export async function GET(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error
  const { admin, userId } = auth
  try {
    const [templates, outreach, messages] = await Promise.all([
      admin.from('distribution_templates').select(TEMPLATE_FIELDS).eq('user_id', userId).order('version', { ascending: false }),
      admin.from('distribution_outreach').select('id,status,step,offer,language,reply,contact_id,email,updated_at,entity:tourism_entities(name)')
        .eq('user_id', userId).limit(MAX_ROWS),
      admin.from('distribution_outreach_messages').select('outreach_id,step,status,template_id').eq('user_id', userId).limit(MAX_ROWS),
    ])
    const unavailable = missing(templates.error, 'distribution_templates')
    if (templates.error && !unavailable) throw templates.error
    if (outreach.error && !missing(outreach.error, 'distribution_outreach')) throw outreach.error
    // Senza la colonna `template_id` si rilegge senza: tutto conta come testo standard.
    let messageRows = messages.data as StatsMessage[] | null
    if (messages.error) {
      if (!missing(messages.error, 'template_id') && !missing(messages.error, 'distribution_outreach_messages')) throw messages.error
      const retry = await admin.from('distribution_outreach_messages').select('outreach_id,step,status').eq('user_id', userId).limit(MAX_ROWS)
      messageRows = (retry.data || []).map((m: any) => ({ ...m, template_id: null }))
    }
    const outreachRows = (outreach.data || []) as unknown as Array<StatsOutreach & { contact_id: string | null; email: string; updated_at: string; entity: { name: string } | null; reply: any }>
    const stats = summarizeTemplateStats(messageRows || [], outreachRows)
    const stepOf = new Map(outreachRows.map((o) => [o.id, o.step]))
    const versionOf = new Map<string, string | null>()
    for (const m of messageRows || []) if (m.status === 'sent' && stepOf.get(m.outreach_id) === m.step) versionOf.set(m.outreach_id, m.template_id)
    const replies = outreachRows
      .filter((o) => o.reply && o.reply.kind && (o.offer || 'resale') === 'packages')
      .sort((a, b) => String(b.reply?.at || b.updated_at).localeCompare(String(a.reply?.at || a.updated_at)))
      .slice(0, 50)
      .map((o) => ({
        outreach_id: o.id, name: o.entity?.name || o.email, email: o.email, contact_id: o.contact_id, language: o.language,
        kind: o.reply.kind, at: o.reply.at || o.updated_at, subject: o.reply.subject || null, text: o.reply.text || null,
        step: o.step, template_id: versionOf.get(o.id) ?? null,
      }))
    const sentPackages = outreachRows.filter((o) => (o.offer || 'resale') === 'packages' && o.step >= 1).length
    return Response.json({ templates: templates.data || [], stats, replies, contacted: sentPackages, unavailable })
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Impossibile caricare i testi') }, { status: 500 })
  }
}

function key(body: Record<string, unknown>) {
  const offer = String(body.offer || 'packages') as TemplateOffer
  const language = String(body.language || '') as Language
  const step = Math.floor(Number(body.step))
  if (!TEMPLATE_OFFERS.includes(offer) || !TEMPLATE_LANGUAGES.includes(language) || ![1, 2, 3].includes(step)) return null
  return { offer, language, step }
}

/** Salva una versione nuova e la rende attiva. */
export async function POST(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error
  const { admin, userId } = auth
  try {
    const body = (await request.json()) as Record<string, unknown>
    const k = key(body)
    if (!k) return Response.json({ error: 'Proposta, lingua o email non valide.' }, { status: 400 })
    const subject = k.step === 1 ? String(body.subject || '').replace(/\s+/g, ' ').trim() : null
    const text = String(body.body || '').replace(/\r\n/g, '\n').trim()
    const note = String(body.note || '').trim().slice(0, 500) || null
    const errors = validateTemplate({ step: k.step, subject, body: text })
    if (errors.length) return Response.json({ error: errors.join(' '), errors }, { status: 400 })
    const last = await admin.from('distribution_templates').select('version').eq('user_id', userId)
      .eq('offer', k.offer).eq('language', k.language).eq('step', k.step).order('version', { ascending: false }).limit(1)
    if (last.error) {
      if (missing(last.error, 'distribution_templates')) return Response.json({ error: 'Manca la migration 20261214110000_distribution_templates.sql: i testi non si salvano ancora.' }, { status: 503 })
      throw last.error
    }
    const version = ((last.data?.[0]?.version as number) || 0) + 1
    const now = new Date().toISOString()
    // Prima si spegne quella attiva (l'indice ne vuole una sola), poi si scrive la nuova già attiva.
    const off = await admin.from('distribution_templates').update({ active: false }).eq('user_id', userId)
      .eq('offer', k.offer).eq('language', k.language).eq('step', k.step).eq('active', true)
    if (off.error) throw off.error
    const inserted = await admin.from('distribution_templates').insert({ user_id: userId, ...k, version, subject, body: text, note,
      active: true, activated_at: now }).select(TEMPLATE_FIELDS).single()
    if (inserted.error) {
      if ((inserted.error as { code?: string }).code === '23505') return Response.json({ error: 'Qualcuno ha salvato nello stesso momento: ricarica la pagina.' }, { status: 409 })
      throw inserted.error
    }
    return Response.json({ template: inserted.data })
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Testo non salvato') }, { status: 500 })
  }
}

/**
 * `{ id }` rende attiva una versione salvata; `{ offer, language, step, standard: true }` torna
 * al testo standard del codice (nessuna versione attiva).
 */
export async function PATCH(request: NextRequest) {
  const auth = await requireWorkspaceOwner(request)
  if ('error' in auth) return auth.error
  const { admin, userId } = auth
  try {
    const body = (await request.json()) as Record<string, unknown>
    let k = key(body)
    let id: string | null = null
    if (typeof body.id === 'string') {
      const row = await admin.from('distribution_templates').select('id,offer,language,step').eq('user_id', userId).eq('id', body.id).maybeSingle()
      if (row.error) throw row.error
      if (!row.data) return Response.json({ error: 'Versione non trovata.' }, { status: 404 })
      id = row.data.id
      k = { offer: row.data.offer, language: row.data.language, step: row.data.step }
    } else if (body.standard !== true) {
      return Response.json({ error: 'Niente da cambiare.' }, { status: 400 })
    }
    if (!k) return Response.json({ error: 'Proposta, lingua o email non valide.' }, { status: 400 })
    const off = await admin.from('distribution_templates').update({ active: false }).eq('user_id', userId)
      .eq('offer', k.offer).eq('language', k.language).eq('step', k.step).eq('active', true)
    if (off.error) {
      if (missing(off.error, 'distribution_templates')) return Response.json({ ok: true })
      throw off.error
    }
    if (id) {
      const on = await admin.from('distribution_templates').update({ active: true, activated_at: new Date().toISOString() })
        .eq('user_id', userId).eq('id', id)
      if (on.error) throw on.error
    }
    return Response.json({ ok: true })
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Versione non cambiata') }, { status: 500 })
  }
}
