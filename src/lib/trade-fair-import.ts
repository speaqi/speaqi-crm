/**
 * Import degli elenchi di fiera in Tourism Intelligence: solo logica pura
 * (classificazione, paese, abbinamento a chi e' gia' nel catalogo, unione fra
 * fiere). La usano `scripts/fairs/import_fairs.ts` e i test.
 *
 * Regola di fondo: un ente e' un'azienda, una fiera e' un tag. Un'azienda che
 * espone in due fiere e' UN ente con DUE partecipazioni (`trade_fair_exhibitors`,
 * una riga per fiera, entrambe con lo stesso `entity_id`).
 */

export type FairSourceRow = {
  source_id: string | null
  name: string
  country_name: string | null
  country_code: string | null
  city: string | null
  website: string | null
  email: string | null
  phone: string | null
  hall: string | null
  stand: string | null
  category: string | null
  description: string | null
  parent: string | null
  source_url: string
}

export type FairDataset = { fair: string; label: string; short: string; source: string; default_country?: string | null; exhibitors: FairSourceRow[] }

/** Ogni chiave di normalizzazione e' la stessa del database (`tourism_name_key`). */
export function nameKey(value: unknown) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[àáâäãå]/g, 'a').replace(/[èéêë]/g, 'e').replace(/[ìíîï]/g, 'i').replace(/[òóôöõ]/g, 'o').replace(/[ùúûü]/g, 'u').replace(/ñ/g, 'n').replace(/ç/g, 'c')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const LEGAL_SUFFIXES = new Set(['srl', 'spa', 'srls', 'scarl', 'snc', 'sas', 'sl', 'sa', 'slu', 'ltd', 'limited', 'llc', 'inc', 'gmbh', 'ag', 'bv', 'plc', 'co', 'company', 'sarl', 'ltda', 'lda'])

/** Nome senza forma giuridica: «Rossi Viaggi S.r.l.» e «Rossi Viaggi» sono la stessa azienda. */
export function legalNameKey(value: unknown) {
  const tokens = nameKey(value).split(' ')
  while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop()
  return tokens.join(' ').replace(/\b(s r l s|s r l|s p a|s c a r l|s l u|s l|b v|l l c)$/, '').trim()
}

const SHARED_DOMAINS = [
  'gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.it', 'outlook.com', 'outlook.it', 'live.com', 'yahoo.com', 'yahoo.it', 'yahoo.es', 'icloud.com',
  'libero.it', 'virgilio.it', 'tiscali.it', 'alice.it', 'tin.it', 'pec.it', 'legalmail.it', 'gruppotim.it', 'aruba.it', 'msn.com', 'protonmail.com',
  'facebook.com', 'instagram.com', 'linkedin.com', 'wixsite.com', 'wordpress.com', 'blogspot.com', 'linktr.ee', 'google.com', 'booking.com', 'tripadvisor.com',
]

/** Dominio proprio di un'azienda (da sito o da email); vuoto per webmail, social e piattaforme. */
export function companyDomain(value: unknown) {
  let text = String(value ?? '').trim().toLowerCase()
  if (!text) return ''
  if (text.includes('@')) text = text.slice(text.lastIndexOf('@') + 1)
  text = text.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0].replace(/:\d+$/, '')
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(text)) return ''
  return SHARED_DOMAINS.some((shared) => text === shared || text.endsWith(`.${shared}`)) ? '' : text
}

export function publicWebsite(value: unknown) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const url = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.') || /\s/.test(text)) return null
    if (/\.(local|internal|localhost|test)$/.test(parsed.hostname)) return null
    return parsed.toString().replace(/\/$/, '').slice(0, 300)
  } catch {
    return null
  }
}

export function validEmail(value: unknown) {
  const text = String(value ?? '').trim().toLowerCase()
  return text.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? text : null
}

// ---------------------------------------------------------------------------
// Paese
// ---------------------------------------------------------------------------

const TLD_COUNTRY: Record<string, string> = {
  it: 'IT', es: 'ES', fr: 'FR', de: 'DE', pt: 'PT', uk: 'GB', nl: 'NL', be: 'BE', ch: 'CH', at: 'AT', gr: 'GR', pl: 'PL', ro: 'RO', hu: 'HU', cz: 'CZ', hr: 'HR',
  si: 'SI', sk: 'SK', bg: 'BG', se: 'SE', no: 'NO', dk: 'DK', fi: 'FI', ie: 'IE', lt: 'LT', lv: 'LV', ee: 'EE', mt: 'MT', cy: 'CY', tr: 'TR', ma: 'MA', eg: 'EG',
  tn: 'TN', za: 'ZA', ke: 'KE', tz: 'TZ', ug: 'UG', na: 'NA', mx: 'MX', ar: 'AR', br: 'BR', cl: 'CL', pe: 'PE', cu: 'CU', do: 'DO', in: 'IN', cn: 'CN',
  jp: 'JP', kr: 'KR', th: 'TH', vn: 'VN', id: 'ID', my: 'MY', sg: 'SG', ph: 'PH', ae: 'AE', sa: 'SA', qa: 'QA', jo: 'JO', il: 'IL', au: 'AU', nz: 'NZ', ca: 'CA',
  ge: 'GE', am: 'AM', az: 'AZ', rs: 'RS', ba: 'BA', al: 'AL', mk: 'MK', ua: 'UA', lk: 'LK', np: 'NP', pa: 'PA', cr: 'CR', ec: 'EC', uy: 'UY',
}

const COUNTRY_NAME: Record<string, string> = {
  italy: 'IT', italia: 'IT', spain: 'ES', espana: 'ES', france: 'FR', germany: 'DE', deutschland: 'DE', portugal: 'PT', 'united kingdom': 'GB', netherlands: 'NL',
  belgium: 'BE', switzerland: 'CH', austria: 'AT', greece: 'GR', poland: 'PL', romania: 'RO', hungary: 'HU', 'czech republic': 'CZ', czechia: 'CZ', croatia: 'HR',
  slovenia: 'SI', slovakia: 'SK', bulgaria: 'BG', sweden: 'SE', norway: 'NO', denmark: 'DK', finland: 'FI', ireland: 'IE', turkey: 'TR', turkiye: 'TR',
  morocco: 'MA', egypt: 'EG', tunisia: 'TN', 'south africa': 'ZA', kenya: 'KE', tanzania: 'TZ', uganda: 'UG', namibia: 'NA', mexico: 'MX', argentina: 'AR',
  brazil: 'BR', chile: 'CL', colombia: 'CO', peru: 'PE', cuba: 'CU', 'dominican republic': 'DO', india: 'IN', china: 'CN', japan: 'JP', 'south korea': 'KR',
  thailand: 'TH', vietnam: 'VN', 'viet nam': 'VN', indonesia: 'ID', malaysia: 'MY', singapore: 'SG', philippines: 'PH', 'united arab emirates': 'AE', 'saudi arabia': 'SA',
  qatar: 'QA', jordan: 'JO', israel: 'IL', australia: 'AU', 'new zealand': 'NZ', canada: 'CA', 'united states': 'US', usa: 'US', georgia: 'GE', armenia: 'AM',
  azerbaijan: 'AZ', serbia: 'RS', albania: 'AL', ukraine: 'UA', 'sri lanka': 'LK', nepal: 'NP', malta: 'MT', cyprus: 'CY', luxembourg: 'LU', iceland: 'IS',
}

export function countryFromName(value: unknown) {
  return COUNTRY_NAME[nameKey(value)] || null
}


/**
 * Padiglioni collettivi di FITUR (enti e regioni che ospitano decine di
 * co-espositori): il paese del padiglione e' quello di chi vi espone. Scritto a
 * mano dall'elenco dei padiglioni 2027; un padiglione assente qui non da' paese.
 */
const PAVILION_COUNTRY_RAW: Record<string, string> = {
  ES: 'Comunitat Valenciana|Agencia Catalana de Turisme|Turismo Costa del Sol|Extremadura|Madrid Destino (Ayuntamiento de Madrid)|Turismo de Gran Canaria|Turismo de Tenerife|Turismo de la Provincia de Sevilla|VisitNavarra|Patronato Prov. de Turismo Costa Blanca|Cantabria, Gobierno de|Turismo de Málaga|Illes Balears|Patronato Provincial de Turismo de Cádiz|Costa de Almería|Castilla y León|Ibiza Turismo|Turismo Lanzarote|Euskadi Basque Country|La Rioja Turismo|Agencia Destino Huelva|Turismo de Galicia|Turismo y Deporte de Andalucía|Turismo de Aragón|Islas Canarias|Turismo de La Gomera|Región de Murcia - Costa Cálida|Diputación Provincial de Jaén|Comunidad de Madrid',
  AR: 'Visit Argentina', DO: 'República Dominicana', CR: 'Instituto Costarricense de Turismo', PR: 'Compañía de Turismo de Puerto Rico|INTECO - Puerto Rico',
  TZ: 'Tanzania Pavilion|Tanzania Local Tour Operator Association', GT: 'Guatemala - INGUAT', PA: 'Visit Panamá', EG: 'Egyptian Tourism Authority', NP: 'Nepal Tourism Board',
  MX: 'México|Destinos de México', US: 'U.S.A. Welcome! Pavilion', LK: 'Sri Lanka Tourism Promotion Bureau', PE: 'PromPerú', IL: 'Israel', HR: 'Oficina Nacional de Turismo de Croacia',
  NL: 'Association Travel Trade Holland', TH: 'Tourism Authority of Thailand', AT: 'Agrupación Proveedores Turísticos de Austria', IT: 'Turismo Italiano - ENIT SpA|Incoming Italia',
  AD: 'Andorra Turisme', BG: 'Bulgaria - Ministry of Tourism', BE: 'Bélgica: Bruselas y Valonia', CO: 'ProColombia|Tolima Corazón de los Andes - COLOMBIA', KE: 'Kenya Association of Tour Operators',
  BR: 'Brasil', HN: 'Instituto Hondureño de Turismo', JP: 'Japan National Tourism Organization|Tokyo Convention & Visitors Bureau', ME: 'Montenegro National Tourism Organisation',
  SI: 'Slovenian Tourist Board', PT: 'Algarve|Pentágono Urbano do Minho|Enoturismo do Centro de Portugal', IS: 'Visit Iceland', ID: 'Wonderful Indonesia', AE: 'Experience Abu Dhabi',
  BT: 'Department of Tourism-Bhutan', CY: 'Cyprus Deputy Ministry of Tourism', PL: 'Polish Tourism Organisation', CA: 'Descubre Canadá', IQ: 'ATTA Iraq', UZ: 'Uzbekistan Tourism Committee',
  KR: 'Organización de Turismo de Corea', NG: 'Nigeria', CZ: 'CzechTourism', SY: 'Syria Ministry of Tourism', TR: 'Go Türkiye', LB: 'Líbano', JM: 'Jamaica Tourist Board',
  RS: 'Serbia National Tourism Organisation', HK: 'Hong Kong Tourism Board', BZ: 'Belize Tourism Board', MU: 'Mauritius Tourism Promotion Authority', NA: 'Namibia', DK: 'Visit Denmark',
  LV: 'Latvia Travel', PH: 'Philippine Department of Tourism', KH: 'Cambodia Tourism Board', IN: 'Kerala Tourism|Madhya Pradesh Tourism Board', MO: 'Macao Government Tourism Office',
  SL: 'Sierra Leone Tourism Board', BA: 'Tourism Association of Sarajevo Canton', CN: 'Oficina de Turismo de China en España', FR: 'Destination Groupes 64 France', FI: 'Visit Finland',
  AO: 'Visit Angola', BS: 'The Islands of The Bahamas', TW: 'Taiwán', MT: 'Visit Malta', LT: 'Lithuania Travel', ST: 'São Tomé e Principe', SX: 'St. Maarten Tourism Bureau',
  ZW: 'Zimbabwe Tourism Authority', GR: 'Greek National Tourism Organisation', AM: 'Nueva Vista Armenia', TN: 'TUNEZ | OFICINA NACIONAL DE TURISMO', DE: 'Bayern a medida // Selva Negra a medida',
}

const PAVILION_COUNTRY = new Map<string, string>()
for (const [code, names] of Object.entries(PAVILION_COUNTRY_RAW)) for (const name of names.split('|')) PAVILION_COUNTRY.set(nameKey(name), code)

export function pavilionCountry(parent: string | null | undefined) {
  return parent ? PAVILION_COUNTRY.get(nameKey(parent)) || null : null
}

export type CountryGuess = { code: string; basis: 'source' | 'domain' | 'parent' | 'fair_default' }

/**
 * Il paese di un espositore: quello pubblicato dalla fonte, altrimenti il
 * dominio del sito o dell'email (solo se e' un dominio nazionale: `.com` non
 * dice niente), altrimenti quello dello stand collettivo che lo ospita.
 */
export function guessCountry(row: FairSourceRow, parentCountry?: string | null): CountryGuess | null {
  const published = (row.country_code || '').toUpperCase() || countryFromName(row.country_name)
  if (published && /^[A-Z]{2}$/.test(published)) return { code: published, basis: 'source' }
  for (const source of [row.website, row.email]) {
    const host = companyDomain(source) || String(source || '').toLowerCase().replace(/^.*@/, '').replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]
    const tld = host.split('.').pop() || ''
    const code = host.includes('.') ? TLD_COUNTRY[tld] : null
    if (code) return { code, basis: 'domain' }
  }
  if (parentCountry) return { code: parentCountry, basis: 'parent' }
  return null
}

// ---------------------------------------------------------------------------
// Classificazione (stesso criterio dell'import TTG, scripts/tourism/ttg.py)
// ---------------------------------------------------------------------------

export type EntityType =
  | 'dmc' | 'tour_operator' | 'travel_agency' | 'accommodation' | 'technology' | 'transport' | 'attraction' | 'association'
  | 'consortium' | 'foundation' | 'chamber' | 'ministry' | 'nto' | 'rto' | 'dmo' | 'cvb' | 'park' | 'tourism_supplier' | 'municipality' | 'other'

/**
 * Tipo da nome e categorie pubblicate. Prudente: quello che non si riconosce
 * resta `other` («da classificare»), mai un tipo indovinato a forza.
 */
export function classifyExhibitor(name: string, category?: string | null, parent?: string | null): { type: EntityType; rule: string } {
  const label = nameKey(name)
  const cat = nameKey(category || '')
  const has = (re: RegExp) => re.test(label)
  const inCat = (re: RegExp) => re.test(cat)

  if (has(/\bdmc\b|destination management company|\bincoming\b|\binbound\b/) || inCat(/\bdmc\b|incoming agencies|destination management/)) return { type: 'dmc', rule: 'dmc_or_incoming' }
  if (has(/\b(?:ministero|ministry|ministerio|ministere|ministerium)\b/)) return { type: 'ministry', rule: 'name_ministry' }
  if (has(/camera di commercio|chamber of commerce|camara de comercio/)) return { type: 'chamber', rule: 'name_chamber' }
  if (has(/\b(?:ayuntamiento|comune di|municipio|municipality|gemeinde|city of|ville de|stadt)\b/) || inCat(/municipalit/)) return { type: 'municipality', rule: 'name_municipality' }
  if (has(/\b(?:patronato|diputacion|turismo de|visit|tourism board|tourist board|tourism authority|tourism office|ente del turismo|ente turismo|convention bureau|cvb|dmo|apt servizi|agenzia regionale|junta de|xunta|generalitat|comunidad de|region de|regione)\b/)
    || inCat(/tourism representatives|tourism boards|destinations|tourism organi[sz]ations|enti del turismo|destinazioni/)) {
    if (has(/convention.{0,15}bureau|\bcvb\b/)) return { type: 'cvb', rule: 'name_cvb' }
    return { type: 'dmo', rule: 'destination_body' }
  }
  if (has(/\bconsorzio\b|\bconsorcio\b|\bconsortium\b/)) return { type: 'consortium', rule: 'name_consortium' }
  if (has(/\bfondazione\b|\bfundacion\b|\bfoundation\b|\bstiftung\b/)) return { type: 'foundation', rule: 'name_foundation' }
  if (has(/parco nazionale|national park|ente parco|parque nacional/)) return { type: 'park', rule: 'name_park' }
  if (has(/\b(?:tour operators?|touroperator|operador(?:a)? turistic[oa]|reiseveranstalter|tours?|tour operator)\b/) || inCat(/tour operators?|reiseveranstalter|group tours|safari holidays|adventure travel|expeditions/)) {
    if (!has(/\b(?:hotel|resort|software|systems?|technolog)\b/)) return { type: 'tour_operator', rule: 'tour_operator' }
  }
  if (has(/\b(?:hotels?|hoteles|resorts?|hostel|hostels|glamping|camping|albergo|alberghi|apartments?|residence|villas?|b&b|bed and breakfast|lodge)\b/) || inCat(/accommodation|hotels|resorts|struttur[ae] ricettiv/)) {
    return { type: 'accommodation', rule: 'accommodation' }
  }
  if (has(/\b(?:viajes|viaggi|travel agency|agenzia(?: di)? viagg\w*|agencia de viajes|reisebuero|reisebüro|travel agent)\b/) || inCat(/travel agenc|agenzie di viaggi/)) return { type: 'travel_agency', rule: 'travel_agency' }
  if (has(/\b(?:airlines?|airways|aerolineas|air|ferries|ferry|cruises?|crociere|crucero|shipping|rail|railway|trenitalia|renfe|bus|bahn|transfer|rent a car|car rental|aeropuerto|airport)\b/) || inCat(/transport|carriers|cruises/)) return { type: 'transport', rule: 'transport' }
  if (has(/\b(?:software|systems?|technolog\w*|digital|platform|booking engine|channel manager|gds|app|ai|data|analytics|cloud|iot|solutions|tech)\b/) || inCat(/travel technology|technolog|ai solutions|software/)) return { type: 'technology', rule: 'technology' }
  if (has(/\b(?:parque tematico|theme park|museo|museum|aquarium|zoo|attraction|attractions|experience|experiences|esperienze|excursions?|escursioni)\b/) || inCat(/attractions|cultural tourism|experiences|tours and activities/)) return { type: 'attraction', rule: 'attraction' }
  if (has(/\b(?:associazione|association|asociacion|asociación|federazione|federation|federacion|verband|union|confederation|confederacion|fiavet|assoviaggi)\b/)) return { type: 'association', rule: 'association' }
  if (has(/\b(?:viaje|travel|turismo|tourism|vacanze|holidays|vacaciones|holiday|trips?|journeys?)\b/)) return { type: 'travel_agency', rule: 'travel_word' }
  return { type: 'other', rule: 'identity_only' }
}

export const TOP_TYPES: EntityType[] = ['tour_operator', 'dmc', 'dmo', 'nto', 'rto', 'cvb']

// ---------------------------------------------------------------------------
// Unione fra fiere e abbinamento al catalogo
// ---------------------------------------------------------------------------

export type CatalogEntity = {
  id: string
  name: string
  country_code: string
  website: string | null
  aliases: string[]
}

export type CatalogIndex = {
  byDomain: Map<string, Set<string>>
  byName: Map<string, Set<string>>
  byLegal: Map<string, Set<string>>
  byId: Map<string, CatalogEntity>
}

function addTo(map: Map<string, Set<string>>, key: string, id: string) {
  if (!key) return
  const set = map.get(key) || new Set<string>()
  set.add(id)
  map.set(key, set)
}

export function buildCatalogIndex(entities: CatalogEntity[]): CatalogIndex {
  const index: CatalogIndex = { byDomain: new Map(), byName: new Map(), byLegal: new Map(), byId: new Map() }
  for (const entity of entities) {
    index.byId.set(entity.id, entity)
    addTo(index.byDomain, companyDomain(entity.website), entity.id)
    for (const label of [entity.name, ...(entity.aliases || [])]) {
      addTo(index.byName, `${entity.country_code}|${nameKey(label)}`, entity.id)
      addTo(index.byLegal, `${entity.country_code}|${legalNameKey(label)}`, entity.id)
    }
  }
  return index
}

export type Match =
  | { state: 'existing'; entityId: string; rule: string }
  | { state: 'review'; entityIds: string[]; rule: string }
  | { state: 'none' }

/**
 * Chi e' gia' nel catalogo. Sicuro solo se il dominio proprio coincide, o se
 * nome (senza forma giuridica) e paese coincidono con un solo ente. Un nome
 * uguale con un sito diverso, o piu' candidati, va a rivedere: non si unisce a caso.
 */
export function matchCatalog(row: { name: string; website: string | null; email: string | null; country: string | null }, index: CatalogIndex): Match {
  const domains = [companyDomain(row.website), companyDomain(row.email)].filter(Boolean)
  for (const domain of domains) {
    const ids = index.byDomain.get(domain)
    if (ids?.size === 1) return { state: 'existing', entityId: [...ids][0], rule: 'domain' }
    if (ids && ids.size > 1) return { state: 'review', entityIds: [...ids], rule: 'ambiguous_domain' }
  }
  if (row.country) {
    const exact = index.byName.get(`${row.country}|${nameKey(row.name)}`)
    const legal = index.byLegal.get(`${row.country}|${legalNameKey(row.name)}`)
    const ids = exact?.size ? exact : legal
    if (ids?.size === 1) {
      const entity = index.byId.get([...ids][0])!
      const known = companyDomain(entity.website)
      const mine = domains[0]
      if (known && mine && known !== mine) return { state: 'review', entityIds: [entity.id], rule: 'same_name_different_site' }
      return { state: 'existing', entityId: entity.id, rule: exact?.size ? 'name_country' : 'legal_name_country' }
    }
    if (ids && ids.size > 1) return { state: 'review', entityIds: [...ids], rule: 'ambiguous_name' }
  } else {
    // Senza paese si accetta solo un nome identico e unico in tutto il catalogo.
    const hits = new Set<string>()
    for (const [key, ids] of index.byLegal) if (key.endsWith(`|${legalNameKey(row.name)}`)) ids.forEach((id) => hits.add(id))
    if (hits.size === 1) return { state: 'existing', entityId: [...hits][0], rule: 'unique_name_any_country' }
    if (hits.size > 1) return { state: 'review', entityIds: [...hits], rule: 'ambiguous_name' }
  }
  return { state: 'none' }
}

/** Chiave con cui lo stesso espositore, visto in fiere diverse, si riconosce prima di entrare nel catalogo. */
export function exhibitorIdentityKey(row: { name: string; website: string | null; email: string | null }) {
  const domain = companyDomain(row.website) || companyDomain(row.email)
  return domain ? `d:${domain}` : `n:${legalNameKey(row.name)}`
}

export type MergedExhibitor = {
  key: string
  name: string
  country: CountryGuess | null
  type: EntityType
  rule: string
  website: string | null
  email: string | null
  phone: string | null
  city: string | null
  fairs: Array<{ fair: string; row: FairSourceRow }>
}

const PREFERRED_TYPE_ORDER: EntityType[] = ['dmc', 'tour_operator', 'ministry', 'nto', 'rto', 'dmo', 'cvb', 'municipality', 'chamber', 'consortium', 'foundation', 'park', 'travel_agency', 'accommodation', 'transport', 'attraction', 'association', 'technology', 'tourism_supplier', 'other']

/**
 * Riunisce le righe di fiere diverse che sono la stessa azienda (stesso
 * dominio proprio, altrimenti stesso nome senza forma giuridica). Per ogni
 * dato vale quello presente in una fiera; fra due tipi diversi vince il piu' specifico.
 */
export function mergeAcrossFairs(datasets: FairDataset[]): MergedExhibitor[] {
  const merged = new Map<string, MergedExhibitor>()
  for (const dataset of datasets) {
    const parentCountry = new Map<string, string>()
    for (const row of dataset.exhibitors) {
      const guess = guessCountry(row)
      if (guess) parentCountry.set(nameKey(row.name), guess.code)
    }
    for (const row of dataset.exhibitors) {
      const website = publicWebsite(row.website)
      const email = validEmail(row.email)
      const parent = row.parent ? pavilionCountry(row.parent) || parentCountry.get(nameKey(row.parent)) : null
      let country = guessCountry({ ...row, website, email }, parent)
      // Fiera di un solo paese (BMT: Napoli) e nessun altro indizio: paese di partenza, segnato come assunto.
      if (!country && dataset.default_country) country = { code: dataset.default_country, basis: 'fair_default' }
      const classified = classifyExhibitor(row.name, row.category, row.parent)
      const key = exhibitorIdentityKey({ name: row.name, website, email })
      const existing = merged.get(key)
      if (!existing) {
        merged.set(key, { key, name: row.name, country, type: classified.type, rule: classified.rule, website, email, phone: row.phone, city: row.city, fairs: [{ fair: dataset.fair, row }] })
        continue
      }
      if (existing.fairs.some((entry) => entry.fair === dataset.fair)) {
        // Due righe della stessa fiera con la stessa identita': il primo vince, l'altra aggiunge solo cio' che manca.
        existing.website ||= website
        existing.email ||= email
        continue
      }
      existing.fairs.push({ fair: dataset.fair, row })
      existing.country ||= country
      existing.website ||= website
      existing.email ||= email
      existing.phone ||= row.phone
      existing.city ||= row.city
      if (PREFERRED_TYPE_ORDER.indexOf(classified.type) < PREFERRED_TYPE_ORDER.indexOf(existing.type)) {
        existing.type = classified.type
        existing.rule = classified.rule
      }
    }
  }
  return [...merged.values()]
}
