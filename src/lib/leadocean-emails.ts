/**
 * Email delle aziende trovate su LeadOcean.
 *
 * LeadOcean non ha l'email dell'azienda: ha solo quelle delle persone che ci lavorano.
 * Due strade, in quest'ordine:
 *  1. una persona per azienda dall'esportazione di LeadOcean (`maxPerCompany: 1`);
 *  2. per le aziende rimaste senza, la casella d'ufficio letta sul loro sito.
 * Qui c'è solo la parte pura: lettura del CSV di LeadOcean, scelta dell'email sul sito,
 * filtri delle persone ricavati da quelli delle aziende e il CSV finale.
 */
import { COMPANY_CSV_HEADER, cleanDomain, companyCsvRow, toCsv, type LeadOceanCompany } from './leadocean-import'

/** Solo indirizzi a cui vale la pena scrivere (lo stesso default della ricerca di LeadOcean). */
export const DELIVERABLE_STATUSES = ['verified', 'catch_all_valid', 'catch_all'] as const

/** Quanti siti legge una richiesta: ognuno può prendere fino a ~30 secondi (home + due pagine). */
export const SITE_BATCH = 8

export type CompanyContact = { name: string; title: string; email: string; status: string }
export type SiteEmail = { email: string | null; error?: string }

/**
 * I filtri delle aziende diventano filtri delle persone che ci lavorano: le parole chiave
 * descrivono l'azienda (`companyKeywords`), paese e città restano quelli della sede.
 */
export function peopleFiltersFromCompanies(filters: Record<string, unknown>) {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(filters)) {
    if (key === 'keywords') out.companyKeywords = value
    else if (key === 'name') out.companyName = value
    else if (['hqCountry', 'hqCity', 'industry', 'excludeIndustry', 'domain', 'employeeRange'].includes(key)) out[key] = value
  }
  out.maxPerCompany = 1
  out.emailStatus = [...DELIVERABLE_STATUSES]
  return out
}

/** CSV con virgolette, virgole o punto e virgola, a capo dentro i campi. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const firstLine = src.slice(0, src.indexOf('\n') === -1 ? src.length : src.indexOf('\n'))
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === sep) { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((cell) => cell !== '')) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((cell) => cell !== '')) rows.push(row)
  return rows
}

/** Dal CSV dell'esportazione di LeadOcean: una persona con email per dominio aziendale. */
export function contactsFromExportCsv(text: string): Map<string, CompanyContact> {
  const [header, ...rows] = parseCsv(text)
  const out = new Map<string, CompanyContact>()
  if (!header) return out
  const col = (...names: string[]) => header.findIndex((h) => names.includes(h.trim().toLowerCase()))
  const domainAt = col('current_company_domain', 'company_domain')
  const nameAt = col('profile_full_name', 'full_name', 'name')
  const titleAt = col('current_job_title', 'job_title', 'title')
  const emailAt = col('email_1_address', 'email')
  const statusAt = col('email_1_status', 'email_status')
  if (domainAt < 0 || emailAt < 0) return out
  for (const row of rows) {
    const domain = cleanDomain(row[domainAt] || '')
    const email = (row[emailAt] || '').trim().toLowerCase()
    const status = statusAt >= 0 ? (row[statusAt] || '').trim() : ''
    if (!domain || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email) || out.has(domain)) continue
    if (status && !(DELIVERABLE_STATUSES as readonly string[]).includes(status)) continue
    out.set(domain, { name: (row[nameAt] || '').trim(), title: titleAt >= 0 ? (row[titleAt] || '').trim() : '', email, status })
  }
  return out
}

/** «info [at] pub.it», «info(at)pub.it», «info @ pub.it»: le forme che i siti usano contro lo spam. */
export function deobfuscateEmails(text: string) {
  return text
    .replace(/\s*[[(]\s*(?:at|chiocciola)\s*[\])]\s*/gi, '@')
    .replace(/\s*[[(]\s*(?:dot|punto)\s*[\])]\s*/gi, '.')
    .replace(/([a-z0-9._%+-])\s+@\s+([a-z0-9.-])/gi, '$1@$2')
}

const PREFERRED = /^(info|informazioni|prenotazioni|prenota|booking|reservations?|contatti|contact|contacts|hello|ciao|staff|direzione|amministrazione|eventi|events|ordini|order|orders|shop|negozio|sales|commerciale|reception)@/
const SKIP_LOCAL = /^(noreply|no-reply|donotreply|privacy|dpo|gdpr|webmaster|postmaster|hostmaster|abuse|wordpress|example|test|support@sentry)/
const hostOf = (website: string) => { try { return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' } }

/**
 * La casella da tenere fra quelle scritte sul sito: solo del dominio del sito (le altre
 * sono di qualcun altro: l'agenzia web, il fornitore), mai PEC, noreply o immagini.
 * Prima le caselle d'ufficio (info@, prenotazioni@…), poi la prima trovata.
 */
export function pickSiteEmail(website: string, texts: string[]): string | null {
  const host = hostOf(website)
  if (!host) return null
  const found = deobfuscateEmails(texts.join('\n')).match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []
  const own: string[] = []
  for (const raw of found) {
    const email = raw.toLowerCase().replace(/^mailto:/, '').replace(/\.$/, '')
    const domain = email.split('@')[1] || ''
    if (!(domain === host || domain.endsWith(`.${host}`) || host.endsWith(`.${domain}`))) continue
    if (/(^|\.)pec\.|legalmail|postacert|(^|\.)cert\./.test(domain)) continue
    if (SKIP_LOCAL.test(email) || /\.(png|jpe?g|webp|svg|gif|css|js)$/.test(email)) continue
    if (!own.includes(email)) own.push(email)
  }
  return own.find((e) => PREFERRED.test(e)) || own[0] || null
}

export const EMAIL_CSV_HEADER = [...COMPANY_CSV_HEADER, 'email', 'fonte_email', 'contatto', 'ruolo_contatto', 'stato_email']

/**
 * Il CSV finale: le colonne delle aziende, più l'email e da dove viene.
 * L'email della persona (LeadOcean) e quella d'ufficio (sito) non si mescolano:
 * «fonte_email» dice quale delle due è.
 */
export function emailCsv(companies: LeadOceanCompany[], contacts: Map<string, CompanyContact>, sites: Map<string, SiteEmail>) {
  const rows = companies.map((company) => {
    const domain = cleanDomain(company.domain || '')
    const person = domain ? contacts.get(domain) : undefined
    const site = domain ? sites.get(domain) : undefined
    const base = companyCsvRow(company)
    if (person) return [...base, person.email, 'LeadOcean (persona)', person.name, person.title, person.status]
    if (site?.email) return [...base, site.email, 'sito', '', '', '']
    return [...base, '', domain ? (site ? (site.error ? `sito non letto: ${site.error}` : 'non trovata sul sito') : 'sito non letto') : 'nessun sito', '', '', '']
  })
  return toCsv(EMAIL_CSV_HEADER, rows)
}
