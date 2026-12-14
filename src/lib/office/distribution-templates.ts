// Testi delle email dell'Agente Distribuzione, modificabili dal CRM (Marketing → Email ai partner).
// Puro e testato. Un testo è un modello con segnaposto: il codice ci mette città, link, prezzo al
// pubblico, presentazione del mittente, rinuncia e firma. Le regole (`validateTemplate`) tengono
// fuori quello che non deve partire: prezzi scritti a mano (quelli all'ingrosso si dicono al
// telefono), link inventati, email senza firma o senza la riga per non essere più contattati.

import type { Language } from './distribution-outreach'

export type TemplateOffer = 'packages'
export const TEMPLATE_OFFERS: readonly TemplateOffer[] = ['packages']
export const TEMPLATE_LANGUAGES: readonly Language[] = ['it', 'en']
export const TEMPLATE_STEPS = [1, 2, 3] as const

/** L'oggetto conta solo per la prima email: i promemoria rispondono nello stesso thread («Re:»). */
export type EmailTemplate = { subject: string | null; body: string }

export type TemplateVars = Record<PlaceholderName, string>

export const PLACEHOLDERS = {
  apertura: 'Una frase su di loro scritta dal modello (può mancare: la riga sparisce)',
  guida: '«la guida di Roma» o «le guide di Roma e Napoli»',
  Guida: 'Come sopra, con la maiuscola (per l’oggetto o l’inizio frase)',
  le_guide: '«la guida» o «le guide», senza città',
  guide_online: 'Frase con le guide online e i loro link',
  link: 'Link della guida principale',
  citta: '«di Roma» / «delle città italiane»',
  prezzo_pubblico: 'Prezzo al pubblico di una guida (14,90 €)',
  mittente: 'Nome di chi scrive',
  opt_out: 'Riga per chiedere di non essere più contattati',
  firma: 'Firma con nome, ruolo e sito',
} as const
export type PlaceholderName = keyof typeof PLACEHOLDERS

const DEFAULTS: Record<TemplateOffer, Record<Language, Record<1 | 2 | 3, EmailTemplate>>> = {
  packages: {
    it: {
      1: {
        subject: '{{Guida}} per i vostri clienti, a prezzo da operatore',
        body: [
          'Buongiorno,\nsono {{mittente}}, fondatore di Speaqi.',
          '{{apertura}}',
          'Con Speaqi Guides pubblichiamo guide digitali delle città: mappa, itinerari e racconti audio e video dei luoghi, in più lingue, da aprire sul telefono senza installare niente. {{guide_online}}',
          'Al pubblico una guida costa {{prezzo_pubblico}}. A tour operator, DMC e agenzie la diamo a pacchetti, a una frazione di quel prezzo:\n- comprate le guide che vi servono, con un codice per ogni cliente;\n- le date insieme al viaggio o le inserite nei vostri pacchetti, come servizio vostro;\n- il cliente apre la guida dal telefono e la usa per tutto il soggiorno.',
          'Se le interessa, mi dica per quante persone all’anno vi servirebbero e le preparo la proposta. Se preferisce, mi lasci un numero e la chiamo io.',
          '{{opt_out}}',
          '{{firma}}',
        ].join('\n\n'),
      },
      2: {
        subject: null,
        body: [
          'Buongiorno,',
          'riprendo in breve la mia email dei giorni scorsi: {{guida}} ({{link}}) a pacchetti per i vostri clienti, a una frazione dei {{prezzo_pubblico}} del prezzo al pubblico.',
          'Per quante persone all’anno vi servirebbero? Con un numero di telefono la chiamo io, bastano cinque minuti.',
          '{{opt_out}}',
          '{{firma}}',
        ].join('\n\n'),
      },
      3: {
        subject: null,
        body: [
          'Buongiorno,',
          'è l’ultima volta che le scrivo su questo. Se in futuro vorrete dare ai vostri clienti {{guida}} e quelle delle altre città, a prezzo da operatore, mi basta una risposta a questa email.',
          'Grazie dell’attenzione e buon lavoro.',
          '{{firma}}',
        ].join('\n\n'),
      },
    },
    en: {
      1: {
        subject: '{{Guida}} for your customers, at trade prices',
        body: [
          'Hello,\nI’m {{mittente}}, founder of Speaqi.',
          '{{apertura}}',
          'Speaqi Guides publishes digital city guides: a map, itineraries and audio and video stories of each place, in several languages, opened on the phone with nothing to install. {{guide_online}}',
          'A guide costs {{prezzo_pubblico}} to the public. To tour operators, DMCs and agencies we sell them in packs, at a fraction of that price:\n- you buy the guides you need, with one code per customer;\n- you give them with the trip or include them in your packages, as your own service;\n- your customers open the guide on their phone and use it throughout their stay.',
          'If you are interested, tell me roughly how many travellers a year and I will prepare a proposal. Or leave me a phone number and I will call you.',
          '{{opt_out}}',
          '{{firma}}',
        ].join('\n\n'),
      },
      2: {
        subject: null,
        body: [
          'Hello,',
          'just a short follow-up on my email from the past days: {{guida}} ({{link}}) in packs for your customers, at a fraction of the {{prezzo_pubblico}} public price.',
          'Roughly how many travellers a year would you need them for? With a phone number I can call you, five minutes are enough.',
          '{{opt_out}}',
          '{{firma}}',
        ].join('\n\n'),
      },
      3: {
        subject: null,
        body: [
          'Hello,',
          'this is the last time I write about this. If one day you would like to give your customers {{guida}} and those of other cities at trade prices, a reply to this email is all it takes.',
          'Thank you for your time and all the best.',
          '{{firma}}',
        ].join('\n\n'),
      },
    },
  },
}

export function defaultTemplate(offer: TemplateOffer, language: Language, step: number): EmailTemplate {
  const s = (Math.min(3, Math.max(1, Math.floor(step))) as 1 | 2 | 3)
  return DEFAULTS[offer][language][s]
}

const PLACEHOLDER_RE = /\{\{\s*([A-Za-z_]+)\s*\}\}/g

/** Riempie i segnaposto; un paragrafo rimasto vuoto (apertura mancante) sparisce. */
export function renderTemplate(template: EmailTemplate, vars: TemplateVars): { subject: string; body: string } {
  const fill = (text: string) => text.replace(PLACEHOLDER_RE, (_, name: string) => (name in vars ? vars[name as PlaceholderName] : ''))
  const body = fill(template.body).replace(/\r\n/g, '\n').split(/\n{2,}/).map((p) => p.replace(/[ \t]+$/gm, '')).filter((p) => p.trim()).join('\n\n')
  return { subject: fill(template.subject || '').replace(/\s+/g, ' ').trim(), body }
}

export const SUBJECT_MAX = 150
export const BODY_MAX = 4000

/** Cosa non va in un testo prima di salvarlo; vuoto = si può salvare. */
export function validateTemplate(input: { step: number; subject?: string | null; body: string }): string[] {
  const errors: string[] = []
  const subject = String(input.subject || '').trim()
  const body = String(input.body || '')
  if (input.step === 1) {
    if (subject.length < 5) errors.push('Manca l’oggetto della prima email.')
    if (subject.length > SUBJECT_MAX) errors.push(`L’oggetto è troppo lungo (massimo ${SUBJECT_MAX} caratteri).`)
  }
  if (body.trim().length < 80) errors.push('Il testo è troppo corto.')
  if (body.length > BODY_MAX) errors.push(`Il testo è troppo lungo (massimo ${BODY_MAX} caratteri).`)
  const all = `${subject}\n${body}`
  const unknown = [...all.matchAll(PLACEHOLDER_RE)].map((m) => m[1]).filter((name) => !(name in PLACEHOLDERS))
  if (unknown.length) errors.push(`Segnaposto sconosciuti: ${[...new Set(unknown)].map((n) => `{{${n}}}`).join(', ')}.`)
  if (/\{\{|\}\}/.test(all.replace(PLACEHOLDER_RE, ''))) errors.push('Una parentesi {{ … }} non è chiusa bene.')
  if (!/\{\{\s*firma\s*\}\}/.test(body)) errors.push('Manca {{firma}}.')
  if (input.step < 3 && !/\{\{\s*opt_out\s*\}\}/.test(body)) errors.push('Nelle prime due email serve {{opt_out}} (la riga per non essere più contattati).')
  // I prezzi all'ingrosso non si scrivono: solo {{prezzo_pubblico}}.
  if (/€\s*\d|\d\s*(€|euro\b|eur\b)|\d\s*%|\bper ?cento\b/i.test(all)) errors.push('Niente cifre in euro o percentuali scritte a mano: usa {{prezzo_pubblico}}; i prezzi per loro si dicono al telefono.')
  const links = [...all.matchAll(/(?:https?:\/\/|www\.)[^\s)]+/gi)].map((m) => m[0])
  if (links.some((l) => !/^(https?:\/\/)?(www\.)?(guides\.)?speaqi\.com(\/|$)/i.test(l))) errors.push('Solo link a speaqi.com: per le guide usa {{link}} o {{guide_online}}.')
  return errors
}

// ——— Numeri per versione ———

export type StatsMessage = { outreach_id: string; step: number; status: string; template_id: string | null }
export type StatsOutreach = { id: string; status: string; step: number; offer: string | null; language: string | null; reply: { kind?: string } | null }

export type VersionStats = { sent: number; replies: number; interested: number; not_interested: number; unsubscribed: number; bounced: number }
const emptyStats = (): VersionStats => ({ sent: 0, replies: 0, interested: 0, not_interested: 0, unsubscribed: 0, bounced: 0 })

/** La chiave di una versione: il suo id, o `default:<lingua>:<tappa>` per il testo standard. */
export const versionKey = (templateId: string | null, language: string | null, step: number) => templateId || `default:${language || 'it'}:${step}`

/**
 * Inviate per versione; una risposta conta per la versione dell'ultima email inviata prima
 * (la tappa a cui il contatto era arrivato). Solo la proposta dei pacchetti.
 */
export function summarizeTemplateStats(messages: readonly StatsMessage[], outreach: readonly StatsOutreach[], offer: TemplateOffer = 'packages') {
  const byOutreach = new Map(outreach.filter((o) => (o.offer || 'resale') === offer).map((o) => [o.id, o]))
  const stats = new Map<string, VersionStats>()
  const at = (key: string) => { if (!stats.has(key)) stats.set(key, emptyStats()); return stats.get(key)! }
  const lastSent = new Map<string, string>()
  for (const m of messages) {
    const o = byOutreach.get(m.outreach_id)
    if (!o || m.status !== 'sent') continue
    const key = versionKey(m.template_id, o.language, m.step)
    at(key).sent++
    if (m.step === o.step) lastSent.set(o.id, key)
  }
  for (const o of byOutreach.values()) {
    const key = lastSent.get(o.id)
    if (!key) continue
    const kind = o.reply?.kind
    if (o.status === 'bounced' || kind === 'bounce') { at(key).bounced++; continue }
    if (!kind) continue
    const s = at(key)
    s.replies++
    if (kind === 'reply') s.interested++
    else if (kind === 'unsubscribe') s.unsubscribed++
    else s.not_interested++
  }
  return Object.fromEntries(stats) as Record<string, VersionStats>
}

/** Risposte su inviate, in punti percentuali interi (null senza invii). */
export function replyRate(stats: VersionStats | undefined) {
  if (!stats?.sent) return null
  return Math.round(((stats.replies) / stats.sent) * 100)
}
