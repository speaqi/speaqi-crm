import { NextRequest } from 'next/server'
import { requireRouteUser } from '@/lib/server/supabase'
import industries from '@/lib/leadocean-industries.json'
import { LEADOCEAN_CATEGORIES, categorySearchFilters } from '@/lib/leadocean-categories'
import { COMPANY_CSV_HEADER, cleanDomain, companyCsvRow, toCsv, toTourismRecord, type LeadOceanCompany, type SkipReason } from '@/lib/leadocean-import'
import { MAX_KEYWORDS, PLAN_SCHEMA, acceptPlan, planPrompt } from '@/lib/leadocean-plan'
import { SITE_BATCH, contactsFromExportCsv, peopleFiltersFromCompanies } from '@/lib/leadocean-emails'
import { findSiteEmails } from '@/lib/server/site-email'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const API = 'https://api.leadocean.io'
/** Aziende in un CSV: si paginano qui (100 a pagina), quindi un tetto basso. Persone: esportazione asincrona di LeadOcean. */
const MAX_COMPANY_EXPORT = 5000
const MAX_PEOPLE_EXPORT = 10000
const PLAN_MODEL = process.env.LEADOCEAN_PLAN_MODEL || 'openai/gpt-5-mini'

// The API key is server-only. Restrict access because searches spend account records.
async function authorize(request: NextRequest) {
  const auth = await requireRouteUser(request)
  if (auth.error) return { error: auth.error }
  if (!auth.isAdmin || auth.user.id !== '212e3b5a-f099-4b40-9ace-b6c25f1db562') return { error: Response.json({ error: 'Accesso riservato agli amministratori.' }, { status: 403 }) }
  return { auth }
}

export async function GET(request: NextRequest) {
  const { error } = await authorize(request)
  if (error) return error
  return Response.json({ configured: Boolean(process.env.LEADOCEAN_API_KEY), planner: Boolean(process.env.OPENROUTER_API_KEY) }, { headers: { 'Cache-Control': 'no-store' } })
}

type Body = Record<string, unknown>
const str = (value: unknown, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const strList = (value: unknown, max: number, len = 120) =>
  Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string').map((item) => item.trim().slice(0, len)).filter(Boolean))].slice(0, max) : []
const fail = (message: string, status = 400) => Response.json({ error: message }, { status })

class InputError extends Error {}

/** I filtri della pagina, singoli (vecchio modulo) o a elenco (piano dal testo), nella forma di LeadOcean. */
function buildFilters(body: Body, kind: 'companies' | 'people') {
  const categories = body.categories === undefined ? [] : body.categories
  if (!Array.isArray(categories) || categories.some((id) => typeof id !== 'string' || !LEADOCEAN_CATEGORIES.some((category) => category.id === id))) throw new InputError('Categoria non valida.')
  const filters: Record<string, unknown> = categorySearchFilters(kind, str(body.query), categories as string[])

  const industryList = [...new Set([str(body.industry), ...strList(body.industries, 15)].filter(Boolean))]
  const badIndustry = industryList.find((name) => !(industries as string[]).includes(name))
  if (badIndustry) throw new InputError(`Settore non riconosciuto: ${badIndustry}. Sceglilo tra quelli suggeriti.`)
  if (industryList.length) filters.industry = industryList

  const countries = [...new Set([str(body.country, 2), ...strList(body.countries, 15, 2)].map((code) => code.toUpperCase()).filter(Boolean))]
  if (countries.some((code) => !/^[A-Z]{2}$/.test(code))) throw new InputError('Usa codici paese di due lettere, per esempio IT.')
  if (countries.length) filters[kind === 'companies' ? 'hqCountry' : 'country'] = countries

  const companyCountry = str(body.companyCountry, 2).toUpperCase()
  if (companyCountry && !/^[A-Z]{2}$/.test(companyCountry)) throw new InputError('Usa un codice paese di due lettere per la sede aziendale, per esempio IT.')
  if (kind === 'people' && companyCountry) filters.hqCountry = [companyCountry]

  // Parole chiave in più dal piano: si sommano a quelle delle categorie.
  const keywords = strList(body.keywords, MAX_KEYWORDS, 60)
  if (keywords.length) {
    const field = kind === 'companies' ? 'keywords' : 'companyKeywords'
    filters[field] = [...new Set([...((filters[field] as string[]) || []), ...keywords])]
  }

  // Settori da togliere: un elenco di parole ampio («panini», «pub») pesca anche chi fa macchine o edilizia.
  const excluded = strList(body.excludeIndustries, 30)
  const badExcluded = excluded.find((name) => !(industries as string[]).includes(name))
  if (badExcluded) throw new InputError(`Settore non riconosciuto: ${badExcluded}.`)
  if (excluded.length) filters.excludeIndustry = excluded

  const cities = strList(body.cities, 10, 60)
  if (cities.length) filters[kind === 'companies' ? 'hqCity' : 'city'] = cities

  const titles = [...new Set([str(body.title), ...strList(body.titles, 10, 80)].filter(Boolean))]
  if (kind === 'people' && titles.length) filters.title = titles

  const domain = str(body.domain)
  if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) throw new InputError('Inserisci un dominio valido, per esempio azienda.com.')
  if (domain) filters.domain = [domain]
  return filters
}

async function leadocean(key: string, path: string, init: { method?: string; body?: unknown } = {}) {
  let upstream: Response
  try {
    upstream = await fetch(`${API}${path}`, {
      method: init.method || 'POST',
      headers: { 'x-api-key': key, 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    })
  } catch {
    return { error: fail('LeadOcean non è raggiungibile. Riprova tra poco.', 502) }
  }
  const json = await upstream.json().catch(() => null)
  if (!upstream.ok || !json || json.success === false) {
    const code = json?.error?.code || json?.code || ''
    const message = upstream.status === 401 || upstream.status === 403
      ? 'La chiave LeadOcean non è valida o non consente questa operazione (per l’esportazione con email serve lo scope «enrich»).'
      : upstream.status === 429
        ? 'Limite temporaneo di LeadOcean raggiunto. Riprova più tardi.'
        : upstream.status === 402
          ? 'Le unità disponibili su LeadOcean non bastano per questa operazione.'
          : code === 'export_filter_unsupported'
            ? 'LeadOcean non riesce ad applicare uno dei filtri a un’esportazione così ampia: restringi paese o settore e riprova.'
            : 'LeadOcean non ha potuto completare la richiesta. Controlla i filtri e riprova.'
    return { error: fail(message, upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502) }
  }
  return { json }
}

function unsupportedError(meta: any, data: any) {
  const unsupported = meta?.unsupportedFilters ?? data?.unsupportedFilters ?? []
  if (!Array.isArray(unsupported) || !unsupported.length) return null
  return fail(unsupported.includes('companyKeywords')
    ? 'LeadOcean non riesce ad applicare le categorie a una ricerca così ampia. Specifica il paese della sede aziendale oppure restringi settore o azienda, poi riprova.'
    : `LeadOcean non ha applicato questi filtri: ${unsupported.join(', ')}. Restringi la ricerca e riprova.`, 422)
}

function companyRow(row: any): LeadOceanCompany {
  const c = row.company_data || {}
  return {
    id: String(c.company_id || row.meta?.source_ids?.company_id || ''),
    name: c.company_name || '',
    domain: c.company_domain || '',
    description: c.company_description || '',
    industry: c.company_industries?.[0]?.name3 || '',
    industries: (c.company_industries || []).map((item: any) => item?.name3).filter(Boolean),
    city: c.company_primary_address?.city || '',
    region: c.company_primary_address?.state || '',
    country: c.company_primary_address?.country_code || '',
    employees: c.company_employees?.number_of_employees ?? null,
    employeesCode: c.company_employees?.number_of_employees_code || '',
    linkedin: c.company_social_links?.linkedin?.url || '',
    decisionMakers: c.company_number_of_decision_makers ?? null,
  }
}

function rowsOf(json: any) {
  const data = json.data ?? json
  return Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : Array.isArray(data.results) ? data.results : Array.isArray(json.items) ? json.items : []
}

/** «Descrivi cosa cerchi»: il modello propone i filtri, `acceptPlan` tiene solo quelli validi. */
async function plan(body: Body) {
  const request = str(body.request, 600)
  if (request.length < 3) return fail('Scrivi cosa cerchi, per esempio «pub e birrerie in Irlanda e Regno Unito».')
  const apiKey = process.env.OPENROUTER_API_KEY?.trim()
  if (!apiKey) return fail('Manca OPENROUTER_API_KEY sul server del CRM: la ricerca a parole non è disponibile.', 503)
  let response: Response
  try {
    response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: PLAN_MODEL,
        messages: [{ role: 'user', content: planPrompt(request) }],
        response_format: { type: 'json_schema', json_schema: { name: 'leadocean_plan', strict: true, schema: PLAN_SCHEMA } },
        provider: { require_parameters: true },
        max_tokens: 3000,
      }),
      signal: AbortSignal.timeout(60000),
    })
  } catch {
    return fail('Il modello non risponde. Riprova tra poco.', 502)
  }
  const json = await response.json().catch(() => null)
  const content = json?.choices?.[0]?.message?.content
  if (!response.ok || typeof content !== 'string') return fail('Il modello non ha prodotto filtri validi. Riprova con altre parole.', 502)
  let parsed: unknown
  try { parsed = JSON.parse(content) } catch { return fail('Il modello non ha prodotto filtri validi. Riprova con altre parole.', 502) }
  const accepted = acceptPlan(parsed)
  if (!accepted.industries.length && !accepted.keywords.length) return fail('Non ho trovato settori o parole chiave adatti: prova a descriverlo diversamente.', 422)
  return Response.json({ plan: accepted })
}

/** Aziende pagina per pagina (100 a pagina) finché si arriva al numero chiesto o finiscono. */
async function collectCompanies(key: string, filters: Record<string, unknown>, limit: number): Promise<{ rows: LeadOceanCompany[] } | { error: Response }> {
  const rows: LeadOceanCompany[] = []
  let cursor = ''
  while (rows.length < limit) {
    const page = Math.min(100, limit - rows.length)
    const result = await leadocean(key, '/v1/companies/search', { body: { ...filters, limit: page, slim: true, ...(cursor ? { cursor } : {}) } })
    if ('error' in result) {
      if (!rows.length) return { error: result.error as Response }
      break // si consegna quello che è arrivato: le righe lette sono già pagate
    }
    const json = result.json
    const meta = json.meta ?? json.data?.meta ?? {}
    const unsupported = unsupportedError(meta, json.data)
    if (unsupported) return { error: unsupported }
    const items = rowsOf(json).map(companyRow)
    rows.push(...items)
    cursor = meta.nextCursor || ''
    if (!cursor || !items.length) break
  }
  return { rows }
}

/** CSV delle aziende, senza email: LeadOcean non ne ha per le aziende. */
async function exportCompanies(key: string, filters: Record<string, unknown>, limit: number) {
  const collected = await collectCompanies(key, filters, limit)
  if ('error' in collected) return collected.error
  const rows = collected.rows
  const csv = toCsv(COMPANY_CSV_HEADER, rows.map(companyCsvRow))
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="leadocean-aziende-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
      'x-rows': String(rows.length),
    },
  })
}

/** Aziende scelte in pagina → Tourism Intelligence, non verificate. Dedup per dominio e per nome (lo fa anche la RPC). */
async function importCompanies(supabase: any, userId: string, body: Body) {
  const raw = Array.isArray(body.items) ? body.items.slice(0, 200) : []
  if (!raw.length) return fail('Seleziona almeno un’azienda.')
  const skipped: Record<string, number> = {}
  const records = []
  for (const item of raw) {
    const out = toTourismRecord((item || {}) as LeadOceanCompany)
    if ('skip' in out) { skipped[out.skip] = (skipped[out.skip] || 0) + 1; continue }
    records.push(out.record)
  }
  // Stesso dominio già nel catalogo: non si crea un doppione con un nome scritto diversamente.
  const domains = [...new Set(records.map((record) => String(record.details.domain)))]
  let known = new Set<string>()
  if (domains.length) {
    const { data, error } = await supabase.from('tourism_entities').select('details').eq('user_id', userId).in('details->>domain', domains)
    if (!error) known = new Set((data || []).map((row: any) => cleanDomain(row?.details?.domain)).filter(Boolean))
  }
  const fresh = records.filter((record) => !known.has(String(record.details.domain)))
  const alreadyByDomain = records.length - fresh.length
  let created = 0, duplicates = 0
  if (fresh.length) {
    const { data, error } = await supabase.rpc('tourism_import', { p_records: fresh, p_relations: [] })
    if (error) return fail(`Import non riuscito: ${error.message}`, 500)
    created = Number(data?.created || 0)
    duplicates = Number(data?.duplicates || 0)
  }
  return Response.json({ created, duplicates: duplicates + alreadyByDomain, skipped: skipped as Partial<Record<SkipReason, number>> })
}

export async function POST(request: NextRequest) {
  const { auth, error } = await authorize(request)
  if (error) return error
  let body: Body
  try { body = await request.json() } catch { return fail('Richiesta non valida.') }
  const action = String(body?.action || '')

  if (action === 'plan') return plan(body)

  const key = process.env.LEADOCEAN_API_KEY
  if (!key) return fail('La chiave API LeadOcean non è configurata sul server del CRM.', 503)

  if (action === 'export_status') {
    const id = str(body.id, 80)
    if (!/^[A-Za-z0-9_-]{4,80}$/.test(id)) return fail('Esportazione non valida.')
    const result = await leadocean(key, `/v1/exports/${encodeURIComponent(id)}`, { method: 'GET' })
    if ('error' in result) return result.error
    const data = result.json.data ?? result.json
    return Response.json({
      status: data.status || 'queued',
      rows: data.rowsWritten ?? data.rows ?? null,
      downloadUrl: data.downloadUrl || null,
      pollAfter: Number(data.pollAfter) || 5,
      error: data.error?.message || data.error || null,
    }, { headers: { 'Cache-Control': 'no-store' } })
  }

  if (action === 'import') {
    if (!auth) return fail('Non autorizzato.', 401)
    return importCompanies(auth.supabase, auth.user.id, body)
  }

  // Email delle aziende, passo 3: la casella d'ufficio letta sul sito, pochi siti per richiesta.
  if (action === 'site_emails') {
    const domains = [...new Set((Array.isArray(body.domains) ? body.domains : []).map((d) => cleanDomain(d)).filter((d): d is string => !!d))].slice(0, SITE_BATCH)
    if (!domains.length) return fail('Nessun sito da leggere.')
    return Response.json({ emails: await findSiteEmails(domains) }, { headers: { 'Cache-Control': 'no-store' } })
  }

  // Email delle aziende, passo 2: il file dell'esportazione delle persone, letto qui, una per dominio.
  if (action === 'contacts_rows') {
    const id = str(body.id, 80)
    if (!/^[A-Za-z0-9_-]{4,80}$/.test(id)) return fail('Esportazione non valida.')
    let upstream: Response
    try {
      upstream = await fetch(`${API}/v1/exports/${encodeURIComponent(id)}/download`, { headers: { 'x-api-key': key }, cache: 'no-store', signal: AbortSignal.timeout(60000) })
    } catch { return fail('LeadOcean non è raggiungibile. Riprova tra poco.', 502) }
    if (!upstream.ok) return fail(upstream.status === 404 || upstream.status === 409 ? 'Il file di LeadOcean non è ancora pronto.' : 'Non riesco a leggere il file di LeadOcean.', upstream.status === 409 ? 409 : 502)
    const contacts = contactsFromExportCsv(await upstream.text())
    return Response.json({ contacts: Object.fromEntries(contacts) }, { headers: { 'Cache-Control': 'no-store' } })
  }

  if (!['companies', 'people'].includes(String(body.kind)) || !['count', 'search', 'export', 'export_rows', 'contacts_start'].includes(action)) return fail('Tipo di ricerca non valido.')
  const kind = body.kind === 'people' ? 'people' : 'companies'
  let filters: Record<string, unknown>
  try { filters = buildFilters(body, kind) } catch (e) { return fail(e instanceof InputError ? e.message : 'Filtri non validi.') }
  if (!Object.keys(filters).length) return fail('Scegli almeno un filtro: settore, parole chiave, paese o categoria.')

  // Email delle aziende, passo 1a: le aziende come righe (le unisce la pagina con le email).
  if (action === 'export_rows') {
    if (kind !== 'companies') return fail('Solo per le aziende.')
    const limit = Math.floor(Number(body.limit))
    if (!Number.isFinite(limit) || limit < 1 || limit > MAX_COMPANY_EXPORT) return fail(`Indica quante aziende, da 1 a ${MAX_COMPANY_EXPORT.toLocaleString('it-IT')}.`)
    const collected = await collectCompanies(key, filters, limit)
    if ('error' in collected) return collected.error
    return Response.json({ rows: collected.rows }, { headers: { 'Cache-Control': 'no-store' } })
  }

  // Email delle aziende, passo 1b: una persona con email per azienda, con l'esportazione di LeadOcean.
  if (action === 'contacts_start') {
    if (kind !== 'companies') return fail('Solo per le aziende.')
    const limit = Math.floor(Number(body.limit))
    if (!Number.isFinite(limit) || limit < 1 || limit > MAX_COMPANY_EXPORT) return fail(`Indica quante aziende, da 1 a ${MAX_COMPANY_EXPORT.toLocaleString('it-IT')}.`)
    const people = peopleFiltersFromCompanies(filters)
    const counted = await leadocean(key, '/v1/people/search', { body: { ...people, count: true, limit: 1 } })
    if ('error' in counted) return counted.error
    const meta = counted.json.meta ?? counted.json.data?.meta ?? {}
    const companies = Number(meta.distinctCompanies ?? counted.json.data?.distinctCompanies)
    const rows = Math.min(limit, Number.isFinite(companies) && companies > 0 ? companies : limit)
    if (body.dry_run === true) return Response.json({ companies: Number.isFinite(companies) ? companies : null, rows })
    if (!Number.isFinite(companies) || companies < 1) return Response.json({ id: null, rows: 0 })
    const result = await leadocean(key, '/v1/exports', {
      body: { filters: people, limit: rows, preset: 'search', reveal: 'email', name: `CRM email aziende ${new Date().toISOString().slice(0, 16).replace('T', ' ')}` },
    })
    if ('error' in result) return result.error
    const data = result.json.data ?? result.json
    return Response.json({ id: data.id, rows, status: data.status || 'queued', pollAfter: Number(data.pollAfter) || 5 })
  }

  if (action === 'export') {
    const max = kind === 'companies' ? MAX_COMPANY_EXPORT : MAX_PEOPLE_EXPORT
    const limit = Math.floor(Number(body.limit))
    if (!Number.isFinite(limit) || limit < 1 || limit > max) return fail(`Indica quante righe esportare, da 1 a ${max.toLocaleString('it-IT')}.`)
    if (kind === 'companies') return exportCompanies(key, filters, limit)
    const result = await leadocean(key, '/v1/exports', {
      body: { filters, limit, preset: 'search', reveal: 'email', name: `CRM ${new Date().toISOString().slice(0, 16).replace('T', ' ')}` },
    })
    if ('error' in result) return result.error
    const data = result.json.data ?? result.json
    return Response.json({ id: data.id, status: data.status || 'queued', limit: data.limit ?? limit, pollAfter: Number(data.pollAfter) || 5 })
  }

  const countOnly = action === 'count'
  const cursor = countOnly ? '' : str(body.cursor, 4096)
  const query: Record<string, unknown> = { ...filters }
  if (cursor) query.cursor = cursor
  if (kind === 'people' && countOnly) { query.count = true; query.limit = 1 }
  else if (!countOnly) { query.limit = 25; query.slim = true }
  const path = kind === 'companies' && countOnly ? '/v1/companies/count' : `/v1/${kind}/search`
  const result = await leadocean(key, path, { body: query })
  if ('error' in result) return result.error
  const json = result.json
  const data = json.data ?? json
  const meta = json.meta ?? data.meta ?? {}
  const unsupported = unsupportedError(meta, data)
  if (unsupported) return unsupported
  if (countOnly) {
    const facets = (data.facets ?? meta.facets ?? {}).industry
    const byIndustry = Array.isArray(facets)
      ? facets.map((f: any) => ({ value: String(f?.value || ''), count: Number(f?.count) || 0 })).filter((f: { value: string }) => f.value).slice(0, 20)
      : []
    return Response.json({ total: data.total ?? meta.total ?? null, industries: byIndustry, unsupportedFilters: [] })
  }
  // Only return the fields needed by the interface; never expose contact enrichment.
  const items = rowsOf(json).map((row: any) => {
    if (kind === 'companies') return companyRow(row)
    const p = row.profile_data || {}, contact = row.contact_data || {}, job = contact.contact_current_experiences?.[0] || {}
    return { name: p.profile_full_name || '', headline: p.profile_headline || '', city: p.profile_address?.city || '', country: p.profile_address?.country_code || '', linkedin: p.profile_url || '', company: job.company_name || '', domain: job.company_domain || '', title: job.job_title || '', industry: job.company_industry || '', hasEmail: Boolean(contact.has_email), emailStatus: contact.email_status || '' }
  })
  return Response.json({ items, total: meta.total ?? null, nextCursor: meta.nextCursor ?? null, depthCapped: Boolean(meta.depthCapped), unsupportedFilters: [], notice: meta.notice ?? null }, { headers: { 'Cache-Control': 'no-store' } })
}
