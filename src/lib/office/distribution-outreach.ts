// Agente Distribuzione: regole pure (niente rete, niente database), coperte da test.
// Chi contattare oggi, cosa scrivere a ogni tappa, quando inviare, come leggere una risposta.
// Il modello scrive al massimo una frase d'apertura su misura (`acceptHook`): il resto del
// testo, con cifre e link, è scritto qui, così non può promettere niente che non esista.

import { guideLabel } from '../tourism-distribution'
import { EMAIL_SENDER_NAME } from '../email-ai-framework'
import { ABROAD_REGIONS } from './partner-profile'
import { GUIDE_RETAIL_PRICE_CENTS, formatEuroCents } from '../guide-packages'

export const DISTRIBUTION_STEPS = 3
/** Giorni lavorativi fra una tappa e la successiva: la 2 dopo 4, la 3 dopo altri 6. */
export const FOLLOWUP_GAP_BUSINESS_DAYS: Readonly<Record<number, number>> = { 1: 4, 2: 6 }
export const DEFAULT_DAILY_NEW = 5
export const MAX_DAILY_NEW = 20
export const DEFAULT_CITY_ORDER = ['roma', 'napoli', 'milano', 'venezia', 'firenze', 'costiera-amalfitana', 'capri', 'bologna', 'pompei'] as const
export const DISTRIBUTION_FROM_DEFAULT = 'info@speaqi.com'
export const GUIDES_HOME = 'https://guides.speaqi.com'

export type Segment = 'operator' | 'agency' | 'hospitality' | 'transport' | 'other'
export type Language = 'it' | 'en'

export function segmentOf(typeCode: string | null | undefined): Segment {
  switch (typeCode) {
    case 'dmc': case 'tour_operator': case 'experience_marketplace': return 'operator'
    case 'travel_agency': case 'ota': case 'bedbank': case 'consortium': case 'network': return 'agency'
    case 'property_manager': case 'accommodation': return 'hospitality'
    case 'ferry_operator': case 'transport': case 'rail_operator': case 'cruise_line': case 'airline': return 'transport'
    default: return 'other'
  }
}

/** Italiano a chi sta in Italia (o a San Marino e in Vaticano), inglese a tutti gli altri. */
export function languageOf(countryCode: string | null | undefined): Language {
  return ['IT', 'SM', 'VA'].includes(String(countryCode || '').toUpperCase()) ? 'it' : 'en'
}

export function emailDomain(email: string) {
  return email.trim().toLowerCase().split('@')[1] || ''
}

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i
/** Caselle che non leggono proposte commerciali, o che appartengono a una persona. */
const WRONG_MAILBOX = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|abuse|privacy|gdpr|dpo|legal|pr|press|media|ufficiostampa|officepress|pressoffice|[a-z]*pressoffice|jobs|careers|lavora(conno)?i|hr|recruiting|invoice|fatture|amministrazione|billing|accounts?)$/

/**
 * Si scrive solo a caselle d'ufficio: la base è il legittimo interesse B2B verso l'azienda,
 * non verso una persona. Niente PEC, niente caselle tecniche o dell'ufficio stampa, niente
 * «nome.cognome».
 */
export function acceptableMailbox(email: string | null | undefined): boolean {
  const value = String(email || '').trim().toLowerCase()
  if (!EMAIL_RE.test(value)) return false
  const [local, domain] = value.split('@')
  if (/(^|\.)pec\.|legalmail|postacert|(^|\.)cert\./.test(domain)) return false
  if (/^(gmail|googlemail|hotmail|outlook|live|yahoo|libero|virgilio|alice|tiscali|icloud|me)\./.test(domain)) return false
  if (WRONG_MAILBOX.test(local)) return false
  if (/^[a-z]{2,}\.[a-z]{2,}$/.test(local) && !/^(info|sales|booking|reservations?|contact|hello)\./.test(local)) return false
  return true
}

export type DistributionRow = {
  entity_id: string
  name: string
  type_code: string | null
  country_code: string | null
  website: string | null
  email: string | null
  score: number
  tier: string
  quick_win: boolean
  guide_slugs: string[]
  commercial_status: string
}

export type DistributionCandidate = DistributionRow & {
  email: string
  domain: string
  guide_slug: string
  segment: Segment
  language: Language
}

/** La guida da proporre: la prima, nell'ordine delle città, fra quelle che l'ente copre. */
export function primaryGuide(slugs: readonly string[], cityOrder: readonly string[] = DEFAULT_CITY_ORDER): string | null {
  for (const slug of cityOrder) if (slugs.includes(slug)) return slug
  return slugs[0] || null
}

const tierRank = (tier: string) => ({ A: 0, B: 1, C: 2, D: 3 } as Record<string, number>)[tier] ?? 4

/**
 * I contatti di oggi: fascia A o B, legati a una guida, con una casella d'ufficio, non
 * già contattati (per ente e per dominio: due marchi dello stesso gruppo sono una persona
 * sola dall'altra parte). Prima le vittorie rapide, poi la fascia, poi il punteggio;
 * fra le città si gira, così una città con trecento enti non si prende tutti i posti.
 */
export function selectDistributionCandidates(input: {
  rows: readonly DistributionRow[]
  limit: number
  excludedEntityIds?: Iterable<string>
  excludedDomains?: Iterable<string>
  excludedEmails?: Iterable<string>
  cityOrder?: readonly string[]
  /** Da quale città parte il giro oggi (cambia ogni giorno). */
  rotation?: number
}): DistributionCandidate[] {
  const limit = Math.max(0, Math.floor(input.limit))
  if (!limit) return []
  const cityOrder = input.cityOrder?.length ? input.cityOrder : DEFAULT_CITY_ORDER
  const skipEntities = new Set(input.excludedEntityIds || [])
  const skipDomains = new Set([...(input.excludedDomains || [])].map((d) => d.toLowerCase()))
  const skipEmails = new Set([...(input.excludedEmails || [])].map((e) => e.toLowerCase()))
  const buckets = new Map<string, DistributionCandidate[]>()
  const sorted = [...input.rows].sort((a, b) => Number(b.quick_win) - Number(a.quick_win)
    || tierRank(a.tier) - tierRank(b.tier) || b.score - a.score || a.entity_id.localeCompare(b.entity_id))
  for (const row of sorted) {
    if (!['A', 'B'].includes(row.tier)) continue
    if (!['new', 'qualified'].includes(row.commercial_status)) continue
    if (skipEntities.has(row.entity_id)) continue
    const email = String(row.email || '').trim().toLowerCase()
    if (!acceptableMailbox(email) || skipEmails.has(email)) continue
    const guide = primaryGuide(row.guide_slugs.filter((s) => cityOrder.includes(s)), cityOrder)
    if (!guide) continue
    const candidate: DistributionCandidate = { ...row, email, domain: emailDomain(email), guide_slug: guide,
      segment: segmentOf(row.type_code), language: languageOf(row.country_code) }
    const list = buckets.get(guide) || []
    list.push(candidate)
    buckets.set(guide, list)
  }
  const cities = cityOrder.filter((c) => buckets.has(c))
  if (!cities.length) return []
  const start = Math.abs(Math.floor(input.rotation || 0)) % cities.length
  const order = [...cities.slice(start), ...cities.slice(0, start)]
  const picked: DistributionCandidate[] = []
  const seenDomains = new Set(skipDomains)
  let progress = true
  while (picked.length < limit && progress) {
    progress = false
    for (const city of order) {
      const list = buckets.get(city)!
      while (list.length) {
        const next = list.shift()!
        if (seenDomains.has(next.domain)) continue
        seenDomains.add(next.domain)
        picked.push(next)
        progress = true
        break
      }
      if (picked.length >= limit) break
    }
  }
  return picked
}

/**
 * I contatti per le guide di città estere: aziende che vendono viaggi all'estero, con una
 * casella d'ufficio, dal valore più alto; un contatto per dominio. Nessuna guida da avere online.
 */
export function selectAbroadCandidates(input: {
  rows: readonly DistributionRow[]
  limit: number
  excludedEntityIds?: Iterable<string>
  excludedDomains?: Iterable<string>
  excludedEmails?: Iterable<string>
}): DistributionCandidate[] {
  const limit = Math.max(0, Math.floor(input.limit))
  if (!limit) return []
  const skipEntities = new Set(input.excludedEntityIds || [])
  const seenDomains = new Set([...(input.excludedDomains || [])].map((d) => d.toLowerCase()))
  const skipEmails = new Set([...(input.excludedEmails || [])].map((e) => e.toLowerCase()))
  const sorted = [...input.rows].sort((a, b) => b.score - a.score || a.entity_id.localeCompare(b.entity_id))
  const picked: DistributionCandidate[] = []
  for (const row of sorted) {
    if (picked.length >= limit) break
    if (!['new', 'qualified'].includes(row.commercial_status) || skipEntities.has(row.entity_id)) continue
    const email = String(row.email || '').trim().toLowerCase()
    if (!acceptableMailbox(email) || skipEmails.has(email)) continue
    const domain = emailDomain(email)
    if (seenDomains.has(domain)) continue
    seenDomains.add(domain)
    picked.push({ ...row, email, domain, guide_slug: '', segment: segmentOf(row.type_code), language: languageOf(row.country_code) })
  }
  return picked
}

/** Alterna due elenchi (rivendita e guide estere), senza ripetere un dominio. */
export function interleaveCandidates(a: readonly DistributionCandidate[], b: readonly DistributionCandidate[]): DistributionCandidate[] {
  const out: DistributionCandidate[] = []
  const domains = new Set<string>()
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    for (const c of [a[i], b[i]]) if (c && !domains.has(c.domain)) { domains.add(c.domain); out.push(c) }
  }
  return out
}

// ——— Calendario ———

/** Aggiunge giorni lavorativi (lun-ven), all'ora di partenza. */
export function addBusinessDays(from: Date, days: number): Date {
  const date = new Date(from.getTime())
  let left = Math.max(0, Math.floor(days))
  while (left > 0) {
    date.setUTCDate(date.getUTCDate() + 1)
    const dow = date.getUTCDay()
    if (dow !== 0 && dow !== 6) left--
  }
  return date
}

export function nextDueAfterStep(step: number, sentAt: Date): Date | null {
  const gap = FOLLOWUP_GAP_BUSINESS_DAYS[step]
  return gap ? addBusinessDays(sentAt, gap) : null
}

const COUNTRY_TZ: Readonly<Record<string, string>> = {
  IT: 'Europe/Rome', SM: 'Europe/Rome', VA: 'Europe/Rome', MT: 'Europe/Malta', FR: 'Europe/Paris', DE: 'Europe/Berlin',
  ES: 'Europe/Madrid', PT: 'Europe/Lisbon', GB: 'Europe/London', IE: 'Europe/Dublin', NL: 'Europe/Amsterdam',
  BE: 'Europe/Brussels', CH: 'Europe/Zurich', AT: 'Europe/Vienna', GR: 'Europe/Athens', HR: 'Europe/Zagreb',
  PL: 'Europe/Warsaw', CZ: 'Europe/Prague', HU: 'Europe/Budapest', RO: 'Europe/Bucharest', SE: 'Europe/Stockholm',
  NO: 'Europe/Oslo', DK: 'Europe/Copenhagen', FI: 'Europe/Helsinki', TR: 'Europe/Istanbul', US: 'America/New_York',
  CA: 'America/Toronto', BR: 'America/Sao_Paulo', AR: 'America/Argentina/Buenos_Aires', MX: 'America/Mexico_City',
  AU: 'Australia/Sydney', NZ: 'Pacific/Auckland', JP: 'Asia/Tokyo', CN: 'Asia/Shanghai', KR: 'Asia/Seoul',
  IN: 'Asia/Kolkata', AE: 'Asia/Dubai', IL: 'Asia/Jerusalem', SG: 'Asia/Singapore', ZA: 'Africa/Johannesburg',
}
export function timeZoneOf(countryCode: string | null | undefined) {
  return COUNTRY_TZ[String(countryCode || '').toUpperCase()] || 'Europe/Rome'
}

/** Si invia in orario d'ufficio del destinatario: lun-ven, dalle 9 alle 17 (ora locale). */
export function withinSendWindow(now: Date, countryCode: string | null | undefined): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timeZoneOf(countryCode), weekday: 'short', hour: '2-digit', hour12: false })
    .formatToParts(now)
  const weekday = parts.find((p) => p.type === 'weekday')?.value || ''
  const hour = Number(parts.find((p) => p.type === 'hour')?.value)
  return !['Sat', 'Sun'].includes(weekday) && hour >= 9 && hour < 17
}

// ——— Testi ———

/** Le pagine delle guide sul negozio (indirizzo = nome della città, Napoli compresa). */
export function guideUrl(slug: string) {
  return `${GUIDES_HOME}/${slug}`
}

const AUDIENCE: Record<Language, Record<Segment, string>> = {
  it: {
    operator: 'nei tour e nei pacchetti che organizzate',
    agency: 'insieme ai viaggi che vendete',
    hospitality: 'ai vostri ospiti',
    transport: 'ai vostri passeggeri',
    other: 'ai vostri clienti',
  },
  en: {
    operator: 'within the tours and packages you organise',
    agency: 'alongside the trips you sell',
    hospitality: 'to your guests',
    transport: 'to your passengers',
    other: 'to your customers',
  },
}

const OPT_OUT: Record<Language, string> = {
  it: 'Se non è un tema che vi riguarda, me lo dica pure con una riga e non la ricontatterò.',
  en: 'If this isn’t relevant for you, just reply with a line and I won’t contact you again.',
}

export function signature(language: Language) {
  return language === 'it' ? `${EMAIL_SENDER_NAME}\nFondatore, Speaqi\n${GUIDES_HOME.replace('https://', '')}`
    : `${EMAIL_SENDER_NAME}\nFounder, Speaqi\n${GUIDES_HOME.replace('https://', '')}`
}

export type MessageInput = {
  step: number; language: Language; segment: Segment; guideSlug: string; hook?: string | null
  /** Altre guide online dove lavora l'azienda (al massimo due in più, oltre alla principale). */
  guides?: readonly string[]
  /** Lavora in tutta Italia: si propone il catalogo, non una città. */
  national?: boolean
  /**
   * `abroad`: guide di città estere su richiesta, a pacchetti (agenzie che vendono viaggi all'estero).
   * `packages`: pacchetti di guide a prezzo da operatore (tour operator, DMC, agenzie italiane).
   */
  offer?: Offer
  /** Le destinazioni estere che nominano (nomi italiani), per dire di quali città parliamo. */
  abroad?: readonly string[]
}

export type Offer = 'resale' | 'abroad' | 'packages'

/** Chi riceve la proposta dei pacchetti: tour operator, DMC e agenzie che scrivono in italiano. */
export function packagesFit(segment: Segment, language: Language): boolean {
  return language === 'it' && (segment === 'operator' || segment === 'agency')
}

const EN_CITY: Record<string, string> = {
  roma: 'Rome', milano: 'Milan', venezia: 'Venice', firenze: 'Florence', napoli: 'Naples', pompei: 'Pompeii',
  'costiera-amalfitana': 'Amalfi Coast', capri: 'Capri', bologna: 'Bologna',
}
export const cityName = (slug: string, language: Language) => (language === 'en' ? EN_CITY[slug] : undefined) || guideLabel(slug)
const andList = (items: string[], language: Language) => items.length < 2 ? items.join('')
  : `${items.slice(0, -1).join(', ')} ${language === 'it' ? 'e' : 'and'} ${items[items.length - 1]}`
const CATALOG_CITIES = ['roma', 'milano', 'firenze', 'venezia', 'napoli']
const ofIt = (slug: string) => (slug === 'costiera-amalfitana' ? 'della Costiera Amalfitana' : `di ${guideLabel(slug)}`)

/** Di quali guide si parla: la principale, fino a due altre dove lavorano, o il catalogo. */
function guidesLine(input: MessageInput) {
  const lang = input.language
  if (input.national) {
    const names = andList(CATALOG_CITIES.map((c) => cityName(c, lang)), lang)
    return {
      subjectCity: lang === 'it' ? 'delle città italiane' : 'Italian city',
      short: lang === 'it' ? `le guide di ${names}` : `the guides to ${names}`,
      live: lang === 'it' ? `Sono online le guide di ${names}, e ne aggiungiamo altre: ${GUIDES_HOME}` : `The guides to ${names} are live, with more on the way: ${GUIDES_HOME}`,
      link: GUIDES_HOME,
    }
  }
  const slugs = [...new Set([input.guideSlug, ...(input.guides || [])])].slice(0, 3)
  // «di Roma e della Costiera Amalfitana»: in italiano la preposizione va per posto.
  const names = lang === 'it' ? andList(slugs.map(ofIt), lang).replace(/^di /, '') : andList(slugs.map((s) => cityName(s, lang)), lang)
  const links = slugs.map(guideUrl).join(lang === 'it' ? ' e ' : ' and ')
  const of = lang === 'it' ? (names.startsWith('della ') ? names : `di ${names}`) : names
  if (slugs.length === 1) return {
    subjectCity: lang === 'it' ? of : names,
    short: lang === 'it' ? `la guida ${of}` : `the ${names} guide`,
    live: lang === 'it' ? `La guida ${of} è online: ${links}` : `The ${names} guide is live: ${links}`,
    link: guideUrl(slugs[0]),
  }
  return {
    subjectCity: lang === 'it' ? of : names,
    short: lang === 'it' ? `le guide ${of}` : `the guides to ${names}`,
    live: lang === 'it' ? `Le guide ${of} sono online: ${links}` : `The guides to ${names} are live: ${links}`,
    link: guideUrl(slugs[0]),
  }
}

/**
 * Le tre email della sequenza. Le cifre (20%) e i link sono solo questi: sono le condizioni
 * del programma partner B2B (accordo standard del 31/10/2026) e le pagine delle guide.
 */
export function buildDistributionMessage(input: MessageInput): { subject: string; body: string } {
  if (input.offer === 'abroad') return buildAbroadMessage(input)
  if (input.offer === 'packages') return buildPackagesMessage(input)
  const g = guidesLine(input)
  const audience = AUDIENCE[input.language][input.segment]
  const hook = input.hook ? `${input.hook.trim()}\n\n` : ''
  const offerIt = g.short.startsWith('le ') ? 'le propongano' : 'la propongano'
  const offerEn = g.short.startsWith('the guides') ? 'them' : 'it'
  if (input.language === 'it') {
    const subject = `Guide ${g.subjectCity} per i vostri clienti: proposta di collaborazione`
    if (input.step === 1) return { subject, body: [
      `Buongiorno,\nsono ${EMAIL_SENDER_NAME}, fondatore di Speaqi.`,
      `${hook}Con Speaqi Guides pubblichiamo guide digitali delle città: mappa, itinerari e racconti audio e video dei luoghi, in più lingue, da aprire sul telefono senza installare niente. ${g.live}`,
      `Cerchiamo partner che ${offerIt} ${audience}. Il modello è semplice:\n- un link e un QR con il vostro nome, e una vetrina con le guide che scegliete;\n- una commissione del 20% sul netto di ogni guida venduta tramite voi, senza costi né minimi;\n- per chi preferisce, codici prepagati da inserire nei vostri pacchetti.`,
      'Se le interessa le mando la presentazione, oppure ci sentiamo dieci minuti quando le è comodo.',
      OPT_OUT.it, signature('it'),
    ].join('\n\n') }
    if (input.step === 2) return { subject: `Re: ${subject}`, body: [
      'Buongiorno,',
      `riprendo in breve la mia email dei giorni scorsi: ${g.short} (${g.link}) da proporre ${audience}, con il 20% su ogni vendita e nessun costo per voi.`,
      'Le posso mandare la presentazione?',
      OPT_OUT.it, signature('it'),
    ].join('\n\n') }
    return { subject: `Re: ${subject}`, body: [
      'Buongiorno,',
      `è l’ultima volta che le scrivo su questo. Se in futuro vorrete offrire ${audience} ${g.short} e quelle delle altre città, con una commissione su ogni vendita, mi basta una risposta a questa email.`,
      'Grazie dell’attenzione e buon lavoro.',
      signature('it'),
    ].join('\n\n') }
  }
  const subject = `${g.subjectCity} city guides for your customers: partnership proposal`
  if (input.step === 1) return { subject, body: [
    `Hello,\nI’m ${EMAIL_SENDER_NAME}, founder of Speaqi.`,
    `${hook}Speaqi Guides publishes digital city guides: a map, itineraries and audio and video stories of each place, in several languages, opened on the phone with nothing to install. ${g.live}`,
    `We are looking for partners to offer ${offerEn} ${audience}. The model is simple:\n- a link and a QR code with your name, and a showcase with the guides you choose;\n- a 20% commission on the net amount of every guide sold through you, with no fees and no minimums;\n- if you prefer, prepaid codes to include in your packages.`,
    'If you are interested I can send you our presentation, or we can have a ten-minute call whenever suits you.',
    OPT_OUT.en, signature('en'),
  ].join('\n\n') }
  if (input.step === 2) return { subject: `Re: ${subject}`, body: [
    'Hello,',
    `just a short follow-up on my email from the past days: ${g.short} (${g.link}) to offer ${audience}, with 20% on every sale and no cost for you.`,
    'May I send you the presentation?',
    OPT_OUT.en, signature('en'),
  ].join('\n\n') }
  return { subject: `Re: ${subject}`, body: [
    'Hello,',
    `this is the last time I write about this. If one day you would like to offer ${g.short} and those of other cities ${audience}, with a commission on every sale, a reply to this email is all it takes.`,
    'Thank you for your time and all the best.',
    signature('en'),
  ].join('\n\n') }
}

/**
 * Pacchetti di guide per tour operator, DMC e agenzie: le comprano in anticipo, un codice per
 * cliente, e le danno con il viaggio. L'email dice il prezzo al pubblico e «a una frazione»:
 * i prezzi all'ingrosso (`guide-packages.ts`) si dicono al telefono e nel preventivo.
 * Chiede quante persone e un numero di telefono: il seguito è una chiamata.
 */
function buildPackagesMessage(input: MessageInput): { subject: string; body: string } {
  const g = guidesLine(input)
  const hook = input.hook ? `${input.hook.trim()}\n\n` : ''
  const retail = formatEuroCents(GUIDE_RETAIL_PRICE_CENTS)
  const plural = g.short.startsWith('le ') || g.short.startsWith('the guides')
  if (input.language === 'it') {
    const subject = `${plural ? 'Le guide' : 'La guida'} ${g.subjectCity} per i vostri clienti, a prezzo da operatore`
    if (input.step === 1) return { subject, body: [
      `Buongiorno,\nsono ${EMAIL_SENDER_NAME}, fondatore di Speaqi.`,
      `${hook}Con Speaqi Guides pubblichiamo guide digitali delle città: mappa, itinerari e racconti audio e video dei luoghi, in più lingue, da aprire sul telefono senza installare niente. ${g.live}`,
      `Al pubblico una guida costa ${retail}. A tour operator, DMC e agenzie la diamo a pacchetti, a una frazione di quel prezzo:\n- comprate le guide che vi servono, con un codice per ogni cliente;\n- le date insieme al viaggio o le inserite nei vostri pacchetti, come servizio vostro;\n- il cliente apre la guida dal telefono e la usa per tutto il soggiorno.`,
      'Se le interessa, mi dica per quante persone all’anno vi servirebbero e le preparo la proposta. Se preferisce, mi lasci un numero e la chiamo io.',
      OPT_OUT.it, signature('it'),
    ].join('\n\n') }
    if (input.step === 2) return { subject: `Re: ${subject}`, body: [
      'Buongiorno,',
      `riprendo in breve la mia email dei giorni scorsi: ${g.short} (${g.link}) a pacchetti per i vostri clienti, a una frazione dei ${retail} del prezzo al pubblico.`,
      'Per quante persone all’anno vi servirebbero? Con un numero di telefono la chiamo io, bastano cinque minuti.',
      OPT_OUT.it, signature('it'),
    ].join('\n\n') }
    return { subject: `Re: ${subject}`, body: [
      'Buongiorno,',
      `è l’ultima volta che le scrivo su questo. Se in futuro vorrete dare ai vostri clienti ${g.short} e quelle delle altre città, a prezzo da operatore, mi basta una risposta a questa email.`,
      'Grazie dell’attenzione e buon lavoro.',
      signature('it'),
    ].join('\n\n') }
  }
  const subject = `${g.subjectCity} city ${plural ? 'guides' : 'guide'} for your customers, at trade prices`
  if (input.step === 1) return { subject, body: [
    `Hello,\nI’m ${EMAIL_SENDER_NAME}, founder of Speaqi.`,
    `${hook}Speaqi Guides publishes digital city guides: a map, itineraries and audio and video stories of each place, in several languages, opened on the phone with nothing to install. ${g.live}`,
    `A guide costs ${retail} to the public. To tour operators, DMCs and agencies we sell them in packs, at a fraction of that price:\n- you buy the guides you need, with one code per customer;\n- you give them with the trip or include them in your packages, as your own service;\n- your customers open the guide on their phone and use it throughout their stay.`,
    'If you are interested, tell me roughly how many travellers a year and I will prepare a proposal. Or leave me a phone number and I will call you.',
    OPT_OUT.en, signature('en'),
  ].join('\n\n') }
  if (input.step === 2) return { subject: `Re: ${subject}`, body: [
    'Hello,',
    `just a short follow-up on my email from the past days: ${g.short} (${g.link}) in packs for your customers, at a fraction of the ${retail} public price.`,
    'Roughly how many travellers a year would you need them for? With a phone number I can call you, five minutes are enough.',
    OPT_OUT.en, signature('en'),
  ].join('\n\n') }
  return { subject: `Re: ${subject}`, body: [
    'Hello,',
    `this is the last time I write about this. If one day you would like to give your customers ${g.short} and those of other cities at trade prices, a reply to this email is all it takes.`,
    'Thank you for your time and all the best.',
    signature('en'),
  ].join('\n\n') }
}

/**
 * Guide di città estere su richiesta, per chi vende viaggi all'estero. Nessun prezzo: le
 * città si preparano dopo l'accordo e i pacchetti si quotano a parte. Le funzioni nominate
 * esistono già (mappa, itinerari, audio e video, più lingue, uso offline, codici prepagati).
 */
function buildAbroadMessage(input: MessageInput): { subject: string; body: string } {
  const lang = input.language
  const hook = input.hook ? `${input.hook.trim()}\n\n` : ''
  const places = [...new Set(input.abroad || [])]
  // Città: «una guida di Parigi e Londra». Paesi: «le città dove mandate i vostri clienti in Tanzania».
  const cities = places.filter((p) => !ABROAD_REGIONS[p]).slice(0, 3)
  const regions = places.filter((p) => ABROAD_REGIONS[p]).slice(0, 3)
  if (lang === 'it') {
    const named = cities.length ? andList(cities, lang) : ''
    const inRegions = regions.length ? andList(regions.map((r) => ABROAD_REGIONS[r]), lang) : ''
    const subject = named ? `Una guida di ${named} per i vostri clienti`
      : inRegions ? `Guide delle città per i vostri viaggi ${inRegions}` : 'Le guide delle città dove mandate i vostri clienti'
    const where = named ? `delle città dove mandate i vostri clienti, a partire da ${named}`
      : inRegions ? `delle città dove mandate i vostri clienti ${inRegions}` : 'delle città dove mandate i vostri clienti'
    if (input.step === 1) return { subject, body: [
      `Buongiorno,\nsono ${EMAIL_SENDER_NAME}, fondatore di Speaqi.`,
      `${hook}Con Speaqi Guides facciamo guide digitali delle città: mappa, itinerari e racconti audio e video dei luoghi, in più lingue, da aprire sul telefono senza installare niente e da usare anche offline. Le guide già online sono qui: ${GUIDES_HOME}`,
      `Vi proponiamo di preparare le guide ${where}:\n- le città le scegliete voi e le prepariamo su richiesta;\n- le date ai clienti insieme al viaggio, con pacchetti di codici prepagati da inserire nelle vostre proposte;\n- il cliente apre la guida dal telefono e la usa durante tutto il soggiorno.`,
      'Se le interessa, mi dica quali città vi servirebbero e le preparo una proposta per i pacchetti.',
      OPT_OUT.it, signature('it'),
    ].join('\n\n') }
    if (input.step === 2) return { subject: `Re: ${subject}`, body: [
      'Buongiorno,',
      `riprendo in breve la mia email dei giorni scorsi: le guide ${where}, preparate su richiesta e date ai clienti con codici prepagati nei vostri pacchetti.`,
      'Quali città vi servirebbero?',
      OPT_OUT.it, signature('it'),
    ].join('\n\n') }
    return { subject: `Re: ${subject}`, body: [
      'Buongiorno,',
      'è l’ultima volta che le scrivo su questo. Se in futuro vorrete dare ai vostri clienti la guida della città in cui li mandate, mi basta una risposta con il nome della città.',
      'Grazie dell’attenzione e buon lavoro.',
      signature('it'),
    ].join('\n\n') }
  }
  const named = andList([...cities, ...regions].slice(0, 3), lang)
  const subject = named ? `City guides for your trips to ${named}` : 'City guides for the places you send your customers'
  const where = named ? `for the cities you send your customers to in ${named}` : 'for the cities you send your customers to'
  if (input.step === 1) return { subject, body: [
    `Hello,\nI’m ${EMAIL_SENDER_NAME}, founder of Speaqi.`,
    `${hook}Speaqi Guides makes digital city guides: a map, itineraries and audio and video stories of each place, in several languages, opened on the phone with nothing to install and usable offline. Our live guides are here: ${GUIDES_HOME}`,
    `We would like to prepare guides ${where}:\n- you choose the cities and we prepare them on request;\n- you give them to your customers with the trip, as packs of prepaid codes included in your offers;\n- your customers open the guide on their phone and use it throughout their stay.`,
    'If you are interested, tell me which cities you would need and I will prepare a proposal for the packs.',
    OPT_OUT.en, signature('en'),
  ].join('\n\n') }
  if (input.step === 2) return { subject: `Re: ${subject}`, body: [
    'Hello,',
    `just a short follow-up on my email from the past days: guides ${where}, prepared on request and given to your customers as prepaid codes in your packages.`,
    'Which cities would you need?',
    OPT_OUT.en, signature('en'),
  ].join('\n\n') }
  return { subject: `Re: ${subject}`, body: [
    'Hello,',
    'this is the last time I write about this. If one day you would like to give your customers a guide to the city you send them to, a reply with the name of the city is all it takes.',
    'Thank you for your time and all the best.',
    signature('en'),
  ].join('\n\n') }
}

/**
 * La frase d'apertura scritta dal modello vale solo se è una frase o due su di loro, senza
 * cifre, link, indirizzi email, prezzi o promesse: altrimenti l'email parte senza.
 */
export function acceptHook(hook: unknown, entityName: string): string | null {
  if (typeof hook !== 'string') return null
  const text = hook.replace(/\s+/g, ' ').trim()
  if (text.length < 30 || text.length > 280) return null
  if (/\d|https?:|www\.|@|€|\$|%/.test(text)) return null
  if ((text.match(/[.!?](\s|$)/g) || []).length > 2) return null
  if (/\b(garantit|gratis|gratuit|free\b|guarantee|miglior|best\b|leader\b|numero uno|unic[oa]\b|only\b)/i.test(text)) return null
  if (/speaqi/i.test(text)) return null
  const words = entityName.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4)
  if (words.length && !words.some((w) => text.toLowerCase().includes(w))) return null
  return text
}

// ——— Risposte ———

export type ReplyKind = 'out_of_office' | 'unsubscribe' | 'not_interested' | 'reply'

/** Una risposta automatica non ferma la sequenza; un «no» la chiude; il resto va a una persona. */
export function classifyReply(input: { subject?: string | null; body?: string | null }): ReplyKind {
  const subject = String(input.subject || '').toLowerCase()
  const body = String(input.body || '').toLowerCase().slice(0, 3000)
  const text = `${subject}\n${body}`
  if (/(risposta automatica|automatic reply|auto[- ]?reply|out of (the )?office|fuori ufficio|abwesenheit|absence|réponse automatique|respuesta automática|sono assente|i am (currently )?(away|out)|on (annual )?leave|in ferie)/.test(text)) return 'out_of_office'
  if (/(unsubscribe|cancellami|cancellatemi|rimuov|togliete|toglietemi|remove (me|us)|do not contact|non contattate|stop (sending|emailing))/.test(text)) return 'unsubscribe'
  if (/(non (siamo|sono) interessat|not interested|no,? grazie|no thank|non ci interessa|non è di nostro interesse|not (a good )?fit for us|we are not looking)/.test(text)) return 'not_interested'
  return 'reply'
}

/**
 * Un numero di telefono scritto nella risposta (firma compresa), per la telefonata: il primo che
 * ha almeno 9 cifre. Niente date, partite IVA o codici d'ordine scambiati per numeri.
 */
export function phoneFromText(text: string | null | undefined): string | null {
  const source = String(text || '')
  const re = /(?:\+|00)?\d[\d\s./()-]{7,18}\d/g
  for (const match of source.matchAll(re)) {
    const raw = match[0].trim()
    const before = source.slice(Math.max(0, (match.index || 0) - 14), match.index || 0).toLowerCase()
    if (/(p\.?\s?iva|vat|c\.?f\.?|cod|iban|n\.\s?ordine)\W*$/.test(before)) continue
    if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(raw)) continue
    const digits = raw.replace(/\D/g, '')
    if (digits.length < 9 || digits.length > 15) continue
    if (/^(?:\+|00)?(?:39)?\s*[03]/.test(raw) || raw.startsWith('+') || raw.startsWith('00')) return raw.replace(/\s+/g, ' ')
  }
  return null
}

/** Un ritorno al mittente: arriva dal server di posta, non da chi abbiamo scritto. */
export function isBounce(input: { from?: string | null; subject?: string | null }): boolean {
  const from = String(input.from || '').toLowerCase()
  const subject = String(input.subject || '').toLowerCase()
  return /(mailer-daemon|postmaster)@/.test(from)
    || /(delivery status notification|undeliverable|mail delivery (failed|subsystem)|returned mail|non recapitabile|impossibile recapitare|delivery has failed)/.test(subject)
}

/** Quale fase della trattativa e quale stato commerciale dopo una risposta. */
export function outcomeOf(kind: Exclude<ReplyKind, 'out_of_office'> | 'bounce'): {
  outreach: 'replied' | 'stopped' | 'bounced'; dealStage: 'trattativa' | 'persa' | null; commercial: 'replied' | 'not_fit' | null
} {
  if (kind === 'bounce') return { outreach: 'bounced', dealStage: null, commercial: null }
  if (kind === 'reply') return { outreach: 'replied', dealStage: 'trattativa', commercial: 'replied' }
  return { outreach: 'stopped', dealStage: 'persa', commercial: 'not_fit' }
}

/** Il giorno di Roma (AAAA-MM-GG) e un numero che cambia ogni giorno, per far girare le città. */
export function romeDay(now: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
export function dayRotation(now: Date) {
  return Math.floor(Date.parse(`${romeDay(now)}T00:00:00Z`) / 86400_000)
}
