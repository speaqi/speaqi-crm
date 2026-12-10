/**
 * LeadOcean → Tourism Intelligence e CSV. Puro, testato in
 * tests/leadocean-import.unit.test.ts.
 *
 * Il classificatore è quello di scripts/tourism/leadocean.py (import del
 * 27/11/2026), portato qui così un'azienda scelta dalla pagina /leadocean
 * entra nel catalogo con le stesse regole: la prima che combacia decide, e
 * un'azienda che non ne soddisfa nessuna non entra. Cambiando una regola,
 * allineare anche lo script.
 */

export type LeadOceanCompany = {
  id?: string
  name: string
  domain?: string
  description?: string
  industry?: string
  industries?: string[]
  city?: string
  region?: string
  country?: string
  employees?: number | null
  employeesCode?: string
  linkedin?: string
  decisionMakers?: number | null
}

export type TourismImportRecord = {
  kind: 'organization'
  name: string
  country_code: string
  type_code: string
  website: string
  email: null
  phone: null
  aliases: string[]
  external_ids: Record<string, string>
  details: Record<string, unknown>
  evidence: { source_url: string; title: string; excerpt: string; fields: string[]; method: 'import' }
}

export type SkipReason = 'missing_name' | 'missing_domain' | 'missing_country' | 'unclassified'

export const SKIP_LABELS: Record<SkipReason, string> = {
  missing_name: 'senza nome',
  missing_domain: 'senza sito (o sito di un portale)',
  missing_country: 'senza paese',
  unclassified: 'attività non riconosciuta (non è un operatore turistico)',
}

const SHARED_DOMAINS = new Set(['facebook.com', 'instagram.com', 'linkedin.com', 'youtube.com', 'twitter.com', 'x.com', 'tripadvisor.com', 'tripadvisor.it', 'booking.com', 'gmail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'libero.it', 'linktr.ee', 'sites.google.com', 'business.site', 'wa.me', 'whatsapp.com', 'wixsite.com', 'blogspot.com', 'wordpress.com', 'altervista.org', 'jimdo.com', 'webnode.it', 'paginegialle.it', 't-online.de', 'gmx.de', 'web.de', 'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'laposte.net', 'pagesjaunes.fr', 'gelbeseiten.de'])

const TYPE_RULES: Array<[string, RegExp]> = [
  ['cvb', /convention\s*(?:&|and)?\s*visitors?\s*bureau/i],
  ['dmo', /\b(?:dmo|destination marketing|tourism board|tourist board|ente (?:del|di promozione del) turismo|office de tourisme|comit[ée] (?:r[ée]gional|d[ée]partemental) du tourisme|tourismusverband|tourismus(?:-)?(?:marketing|gesellschaft|zentrale)|verkehrsverein)\b/i],
  ['dmc', /\b(?:dmc|destination management|incoming|receptive|inbound tour|agence r[ée]ceptive|r[ée]ceptif)/i],
  ['tour_operator', /\btour[\s-]?op[eé]rat(?:or|eur)|\breiseveranstalter|\bvoyagiste|\bgruppenreisen|\bstudienreisen|\bbusreisen|\bcircuits? (?:organis|accompagn)/i],
  ['travel_agency', /\b(?:agenzi[ae] (?:di )?viagg|travel agen|agenzia turistica|agence (?:de )?voyages?|reiseb[üu]ro|reiseagentur|reisevermittl|croisi[eè]res?)|kreuzfahrt/i],
  ['property_manager', /property manag\w*.{0,120}(?:affitt\w* brev|short[\s-]?term|vacanz|holiday|turistic|airbnb|host|extra[\s-]?alberghier|ferien|saisonni)|(?:affitt\w* brev|short[\s-]?term|vacanz|holiday|turistic|airbnb|extra[\s-]?alberghier).{0,120}property manag|gestion\w* (?:professional\w* )?(?:di |degli |delle )?(?:affitt\w* brev|case vacanz|appartamenti|immobili turistic|locazion\w* turistic|strutture extra)|\bco[\s-]?host|hosting management|short[\s-]?term rental (?:management|company|specialist)|specialized in short[\s-]?term rental|conciergerie|gestion (?:de )?locations? (?:saisonni|de vacances)|location saisonni[eè]re.{0,80}gestion|(?:agency|agence|company|soci[ée]t[ée]).{0,60}(?:seasonal rentals?|vacation rentals? management|locations? saisonni[eè]res?)|ferienwohnungs?(?:-|\s)?(?:vermietung|verwaltung|vermittlung)|ferienhaus(?:-|\s)?(?:vermietung|verwaltung|vermittlung)/i],
  ['accommodation', /\b(?:hotels?|h[ôo]tels?|resorts?|albergh\w*|holiday homes?|case vacanz\w*|casa vacanz\w*|vacation rentals?|apartments?|appartamenti|b&b|agriturism\w*|residence|r[ée]sidences?|g[iî]tes?|chambres? d.h[ôo]tes|camping\w*|pension|gasthof|gasthaus|ferienwohnung\w*|ferienh[äa]us\w*|ferienpark|jugendherberge)\b|hotelgruppe|hotelkette/i],
  ['tourism_supplier', /\b(?:tours?|escursion|visite guidate|guided|experiences?|esperienz|gite|itinerar|excursions?|visites? guid[ée]es|stadtf[üu]hrung\w*|f[üu]hrungen|ausfl[üu]g\w*|erlebnis\w*)/i],
  ['cruise_line', /\b(?:cruises?|cruise line|river cruises?|flusskreuzfahrt\w*|reederei)\b/i],
  ['travel_agency', /(?<![pP])reise|touristik|\btravel\b|voyage|\bs[ée]jours?\b|\bvacances\b|\burlaub|\bviagg[io]\b|\bviaggiturismo\b/i],
]

const CHAIN_SIGNAL = /\b(?:hotels|h[ôo]tels|resorts|alberghi|collection|group|groupe|gruppe|gruppo|catena|cha[iî]ne|chain|brand|hotel management company|gestione alberghier\w*|hotelgruppe|hotelkette|\d+\s+(?:strutture|properties|propriet\w*|h[ôo]tels|[ée]tablissements|h[äa]user))\b/i

export function cleanText(value: unknown) {
  return String(value ?? '')
    .replace(/\\'/g, "'")
    .replace(/[​-‍﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function nameKey(value: unknown) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\W_]+/gu, ' ')
    .trim()
}

/** Dominio pulito, o null per un dominio di portale/social/webmail (non dice chi è l'azienda). */
export function cleanDomain(value: unknown) {
  const host = String(value ?? '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split('/')[0].split('?')[0].replace(/^www\./, '')
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null
  for (const shared of SHARED_DOMAINS) if (host === shared || host.endsWith(`.${shared}`)) return null
  return host
}

export function classifyCompany(name: string, description: string) {
  const haystack = `${name} ${description}`
  for (const [code, rule] of TYPE_RULES) if (rule.test(haystack)) return code
  return null
}

export function toTourismRecord(company: LeadOceanCompany): { record: TourismImportRecord } | { skip: SkipReason } {
  const name = cleanText(company.name)
  if (name.length < 2 || name.length > 200 || !nameKey(name)) return { skip: 'missing_name' }
  const domain = cleanDomain(company.domain)
  if (!domain) return { skip: 'missing_domain' }
  const country = cleanText(company.country).toUpperCase()
  if (!/^[A-Z]{2}$/.test(country)) return { skip: 'missing_country' }
  const description = cleanText(company.description)
  const type = classifyCompany(name, description)
  if (!type) return { skip: 'unclassified' }

  const linkedin = cleanText(company.linkedin)
  const linkedinOk = linkedin.startsWith('https://www.linkedin.com/company/')
  const industries = (company.industries?.length ? company.industries : company.industry ? [company.industry] : []).map(cleanText).filter(Boolean)
  const city = cleanText(company.city) || null
  const region = cleanText(company.region) || null
  const employees = cleanText(company.employeesCode) || (company.employees != null ? String(company.employees) : '') || null
  const website = `https://${domain}/`
  const excerpt = `Scheda azienda LeadOcean: settore ${industries.join(', ') || 'n.d.'}; dipendenti ${employees || 'n.d.'}; sede ${[city, region, country].filter(Boolean).join(', ')}. ${description}`.slice(0, 2000)
  const externalIds: Record<string, string> = {}
  if (company.id) externalIds.leadocean = cleanText(company.id).slice(0, 150)
  if (linkedinOk) externalIds.linkedin = linkedin.slice(0, 300)

  return {
    record: {
      kind: 'organization',
      name,
      country_code: country,
      type_code: type,
      website,
      email: null,
      phone: null,
      aliases: [],
      external_ids: externalIds,
      details: {
        description: description.slice(0, 2000),
        domain,
        hq_city: city,
        hq_region: region,
        employees,
        industries,
        decision_makers: company.decisionMakers ?? null,
        hotel_group: type === 'accommodation' && CHAIN_SIGNAL.test(`${name} ${description}`),
        acquisition: { source: 'leadocean', self_reported: false, classification_rule: 'leadocean_name_description_keywords', via: 'crm_explorer' },
      },
      evidence: {
        source_url: linkedinOk ? linkedin : website,
        title: `LeadOcean — ${name}`.slice(0, 200),
        excerpt,
        fields: ['name', 'country_code', 'type_code', 'website'],
        method: 'import',
      },
    },
  }
}

/** CSV con punto e virgola e BOM: si apre in Excel. Le formule non partono (prefisso '). */
export function toCsv(header: string[], rows: Array<Array<unknown>>) {
  const cell = (value: unknown) => {
    let text = value == null ? '' : String(value)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return '﻿' + [header, ...rows].map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n'
}

export const COMPANY_CSV_HEADER = ['nome', 'sito', 'settore', 'città', 'paese', 'dipendenti', 'linkedin', 'descrizione', 'id_leadocean']

export function companyCsvRow(c: LeadOceanCompany) {
  return [c.name, c.domain ? `https://${c.domain}` : '', c.industry, c.city, c.country, c.employeesCode || c.employees, c.linkedin, c.description, c.id]
}
