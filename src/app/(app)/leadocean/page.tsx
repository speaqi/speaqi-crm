'use client'

import { FormEvent, useEffect, useRef, useState } from 'react'
import { apiFetch } from '@/lib/api'
import { createClient } from '@/lib/supabase'
import { useCRMContext } from '@/components/layout/CRMContext'
import styles from './page.module.css'
import industries from '@/lib/leadocean-industries.json'
import { LEADOCEAN_CATEGORY_GROUPS } from '@/lib/leadocean-categories'
import { SKIP_LABELS, type SkipReason } from '@/lib/leadocean-import'
import { MAX_KEYWORDS, parseKeywordList } from '@/lib/leadocean-plan'
import { SITE_BATCH, emailCsv, type CompanyContact, type SiteEmail } from '@/lib/leadocean-emails'
import { cleanDomain, type LeadOceanCompany } from '@/lib/leadocean-import'

type Kind = 'companies' | 'people'
type Result = { id?: string; name: string; domain?: string; description?: string; industry?: string; industries?: string[]; city?: string; region?: string; country?: string; employees?: number | null; employeesCode?: string; linkedin?: string; decisionMakers?: number | null; headline?: string; company?: string; title?: string; hasEmail?: boolean; emailStatus?: string }
type Facet = { value: string; count: number }
type ResponseData = { items?: Result[]; total: number | null; industries?: Facet[]; nextCursor?: string | null; depthCapped?: boolean; unsupportedFilters?: string[]; notice?: string | null }
/** Filtri a elenco che arrivano dal piano («Descrivi cosa cerchi») e si possono togliere uno per uno. */
type Extra = { industries: string[]; keywords: string[]; countries: string[]; cities: string[]; titles: string[]; excludeIndustries: string[] }
type Filters = { query: string; country: string; industry: string; title: string; domain: string; companyCountry: string; categories: string[]; extra: Extra }
type Plan = Omit<Extra, 'excludeIndustries'> & { kind: Kind; explanation: string }
/** «Scarica con le email»: aziende, poi una persona per azienda da LeadOcean, poi i siti. */
type EmailJob = { phase: 'companies' | 'contacts' | 'sites' | 'done' | 'error'; note: string; companies: number; contacts: number; sitesTotal: number; sitesDone: number; sitesFound: number; error?: string }
type ExportState = { kind: Kind; id?: string; status: string; rows?: number | null; downloadUrl?: string | null; error?: string | null }

const noExtra: Extra = { industries: [], keywords: [], countries: [], cities: [], titles: [], excludeIndustries: [] }
const empty: Filters = { query: '', country: '', industry: '', title: '', domain: '', companyCountry: '', categories: [], extra: noExtra }
const EXTRA_LABELS: Record<keyof Extra, string> = { industries: 'Settori', keywords: 'Parole chiave', countries: 'Paesi', cities: 'Città', titles: 'Ruoli', excludeIndustries: 'Settori esclusi' }

function safeUrl(value?: string, domain = false) {
  if (!value) return null
  try { const url = new URL(domain ? `https://${value}` : value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null } catch { return null }
}
function format(value: number) { return value.toLocaleString('it-IT') }
function payload(kind: Kind, f: Filters) {
  const { extra, ...rest } = f
  return { ...rest, ...extra, kind }
}

export default function LeadOceanPage() {
  const { isAdmin } = useCRMContext()
  const [kind, setKind] = useState<Kind>('companies')
  const [filters, setFilters] = useState<Filters>(empty)
  const [active, setActive] = useState<{ kind: Kind; filters: Filters } | null>(null)
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [planner, setPlanner] = useState(false)
  const [items, setItems] = useState<Result[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [facets, setFacets] = useState<Facet[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [depthCapped, setDepthCapped] = useState(false)
  const [warnings, setWarnings] = useState<string[]>([])
  const [searched, setSearched] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [request, setRequest] = useState('')
  const [explanation, setExplanation] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [importNote, setImportNote] = useState('')
  const [exportLimit, setExportLimit] = useState('500')
  const [exporting, setExporting] = useState<ExportState | null>(null)
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [emailJob, setEmailJob] = useState<EmailJob | null>(null)
  const emailData = useRef<{ companies: LeadOceanCompany[]; contacts: Map<string, CompanyContact>; sites: Map<string, SiteEmail>; stop: boolean }>({ companies: [], contacts: new Map(), sites: new Map(), stop: false })

  useEffect(() => { if (isAdmin) apiFetch<{ configured: boolean; planner?: boolean }>('/api/leadocean').then(x => { setConfigured(x.configured); setPlanner(Boolean(x.planner)) }).catch(e => setError(e.message)) }, [isAdmin])
  useEffect(() => () => { if (pollRef.current) clearTimeout(pollRef.current) }, [])

  function update(field: Exclude<keyof Filters, 'categories' | 'extra'>, value: string) { setFilters(f => ({ ...f, [field]: value })) }
  function toggleCategory(id: string) { setFilters(f => ({ ...f, categories: f.categories.includes(id) ? f.categories.filter(item => item !== id) : [...f.categories, id] })) }
  function removeExtra(group: keyof Extra, value: string) { setFilters(f => ({ ...f, extra: { ...f.extra, [group]: f.extra[group].filter(item => item !== value) } })) }
  function resetResults() { setItems([]); setTotal(null); setFacets([]); setCursor(null); setDepthCapped(false); setWarnings([]); setSearched(false); setActive(null); setError(''); setSelected(new Set()); setImportNote('') }

  /** Conta gratis e mostra in quali settori cadono i risultati, per togliere quelli fuori tema. */
  async function countFor(nextKind: Kind, nextFilters: Filters) {
    const data = await apiFetch<ResponseData>('/api/leadocean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload(nextKind, nextFilters), action: 'count' }) })
    setTotal(data.total)
    setFacets(nextKind === 'companies' ? data.industries || [] : [])
    if (data.total != null) setExportLimit(String(Math.min(data.total, nextKind === 'companies' ? 5000 : 10000) || 1))
    return data
  }

  async function excludeIndustry(name: string) {
    const nextFilters: Filters = { ...filters, extra: { ...filters.extra, excludeIndustries: [...filters.extra.excludeIndustries, name] } }
    resetResults(); setFilters(nextFilters); setBusy('count')
    try { await countFor(kind, nextFilters) } catch (err) { setError(err instanceof Error ? err.message : 'Conteggio non riuscito.') }
    finally { setBusy('') }
  }

  async function run(action: 'count' | 'search', next = false) {
    const chosen = next && active ? active : { kind, filters }
    setBusy(next ? 'next' : action); setError(''); setImportNote('')
    try {
      const data = await apiFetch<ResponseData>('/api/leadocean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload(chosen.kind, chosen.filters), action, cursor: next ? cursor : undefined }) })
      setWarnings([...(data.unsupportedFilters?.length ? [`Filtri non applicati da LeadOcean: ${data.unsupportedFilters.join(', ')}. I risultati potrebbero essere più ampi.`] : []), ...(data.notice ? [data.notice] : [])])
      setTotal(data.total)
      if (action === 'count') setFacets(chosen.kind === 'companies' ? data.industries || [] : [])
      if (action === 'search') { setItems(data.items || []); setCursor(data.nextCursor || null); setDepthCapped(Boolean(data.depthCapped)); setSearched(true); setActive(chosen); setSelected(new Set()) }
      else { setItems([]); setCursor(null); setSearched(false); setActive(null) }
      if (data.total != null) setExportLimit(String(Math.min(data.total, chosen.kind === 'companies' ? 5000 : 10000) || 1))
    } catch (e) { setError(e instanceof Error ? e.message : 'Ricerca non riuscita.') }
    finally { setBusy('') }
  }

  /** «Descrivi cosa cerchi»: il CRM propone settori, parole chiave e paesi; si contano subito, gratis. */
  async function makePlan(e: FormEvent) {
    e.preventDefault()
    if (!request.trim()) return
    setBusy('plan'); setError('')
    // Un elenco incollato si usa così com'è: tutte le parole, nessun settore che restringa, nessun costo.
    const list = parseKeywordList(request)
    if (list) {
      const nextFilters: Filters = { ...empty, country: filters.country, extra: { ...noExtra, keywords: list } }
      resetResults(); setKind('companies'); setFilters(nextFilters)
      setExplanation(`Cerco le aziende che usano almeno una di queste ${list.length} parole${list.length === MAX_KEYWORDS ? ` (ne tengo al massimo ${MAX_KEYWORDS})` : ''}. Se compaiono settori fuori tema, toglili con «Escludi».`)
      try { await countFor('companies', nextFilters) } catch (err) { setError(err instanceof Error ? err.message : 'Conteggio non riuscito.') }
      finally { setBusy('') }
      return
    }
    try {
      const { plan } = await apiFetch<{ plan: Plan }>('/api/leadocean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'plan', request }) })
      const nextFilters: Filters = { ...empty, extra: { ...noExtra, industries: plan.industries, keywords: plan.keywords, countries: plan.countries, cities: plan.cities, titles: plan.titles } }
      resetResults()
      setKind(plan.kind)
      setFilters(nextFilters)
      setExplanation(plan.explanation)
      await countFor(plan.kind, nextFilters)
    } catch (err) { setError(err instanceof Error ? err.message : 'Non sono riuscito a preparare la ricerca.') }
    finally { setBusy('') }
  }

  async function importSelected() {
    const chosen = items.filter((_, index) => selected.has(index))
    if (!chosen.length) return
    if (!window.confirm(`Aggiungere ${chosen.length} aziende a Tourism Intelligence come «da verificare»? Non parte nessuna email: l'Agente Distribuzione cercherà l'email d'ufficio sul sito.`)) return
    setBusy('import'); setError(''); setImportNote('')
    try {
      const r = await apiFetch<{ created: number; duplicates: number; skipped: Partial<Record<SkipReason, number>> }>('/api/leadocean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'import', items: chosen }) })
      const skipped = Object.entries(r.skipped || {}).map(([reason, n]) => `${n} ${SKIP_LABELS[reason as SkipReason] || reason}`)
      setImportNote([`${r.created} aggiunte a Tourism Intelligence`, r.duplicates ? `${r.duplicates} c'erano già` : '', skipped.length ? `saltate: ${skipped.join(', ')}` : ''].filter(Boolean).join(' · ') + '.')
      setSelected(new Set())
    } catch (err) { setError(err instanceof Error ? err.message : 'Import non riuscito.') }
    finally { setBusy('') }
  }

  async function pollExport(id: string, after: number) {
    pollRef.current = setTimeout(async () => {
      try {
        const s = await apiFetch<{ status: string; rows: number | null; downloadUrl: string | null; pollAfter: number; error: string | null }>('/api/leadocean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'export_status', id }) })
        setExporting({ kind: 'people', id, status: s.status, rows: s.rows, downloadUrl: s.downloadUrl, error: s.error })
        if (!s.downloadUrl && !['failed', 'cancelled'].includes(s.status)) void pollExport(id, Math.max(3, s.pollAfter || 5))
      } catch (err) { setExporting({ kind: 'people', id, status: 'error', error: err instanceof Error ? err.message : 'Stato non leggibile' }) }
    }, after * 1000)
  }

  async function startExport() {
    const limit = Math.floor(Number(exportLimit))
    if (!Number.isFinite(limit) || limit < 1) { setError('Indica quante righe esportare.'); return }
    const cost = Math.min(limit, total ?? limit)
    if (!window.confirm(`Esportare fino a ${format(limit)} ${kind === 'companies' ? 'aziende' : 'persone, con email'}? Costa circa ${format(cost)} unità LeadOcean.`)) return
    setError('')
    if (kind === 'people') {
      setExporting({ kind, status: 'queued' })
      try {
        const r = await apiFetch<{ id: string; status: string; pollAfter: number }>('/api/leadocean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload(kind, filters), action: 'export', limit }) })
        setExporting({ kind, id: r.id, status: r.status })
        void pollExport(r.id, r.pollAfter || 5)
      } catch (err) { setExporting(null); setError(err instanceof Error ? err.message : 'Esportazione non avviata.') }
      return
    }
    setExporting({ kind, status: 'running' })
    try {
      const { data: { session } } = await createClient().auth.getSession()
      const response = await fetch('/api/leadocean', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) }, body: JSON.stringify({ ...payload(kind, filters), action: 'export', limit }) })
      if (!response.ok) { const j = await response.json().catch(() => null); throw new Error(j?.error || 'Esportazione non riuscita.') }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `leadocean-aziende-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setExporting({ kind, status: 'done', rows: Number(response.headers.get('x-rows')) || null })
    } catch (err) { setExporting(null); setError(err instanceof Error ? err.message : 'Esportazione non riuscita.') }
  }

  const post = <T,>(body: Record<string, unknown>) => apiFetch<T>('/api/leadocean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const wait = (seconds: number) => new Promise(resolve => setTimeout(resolve, seconds * 1000))

  function downloadEmailCsv() {
    const d = emailData.current
    const blob = new Blob([emailCsv(d.companies, d.contacts, d.sites)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `leadocean-aziende-email-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  /**
   * Le email delle aziende in tre passi: le aziende (1 unità l'una), una persona con email per
   * azienda dall'esportazione di LeadOcean (1 unità per persona trovata), poi la casella
   * d'ufficio letta sul sito delle altre (gratis, qualche secondo a sito, pagina aperta).
   */
  async function startEmailExport() {
    const limit = Math.floor(Number(exportLimit))
    if (!Number.isFinite(limit) || limit < 1 || limit > 5000) { setError('Indica quante aziende, da 1 a 5.000.'); return }
    setError('')
    const base = { ...payload('companies', filters), limit }
    let withEmail: number | null = null
    try { withEmail = (await post<{ companies: number | null }>({ ...base, action: 'contacts_start', dry_run: true })).companies }
    catch (err) { setError(err instanceof Error ? err.message : 'Conteggio non riuscito.'); return }
    const people = Math.min(limit, withEmail ?? limit)
    const companiesCount = Math.min(limit, total ?? limit)
    if (!window.confirm(`Scarico ${format(companiesCount)} aziende (${format(companiesCount)} unità LeadOcean) e l'email di una persona per ${format(people)} aziende (circa ${format(people)} unità).\n\nPoi leggo il sito delle altre per trovare l'email d'ufficio: è gratis ma lento (qualche secondo a sito). Lascia la pagina aperta; puoi fermarti e scaricare quello che c'è in qualunque momento.`)) return
    const d = emailData.current
    d.companies = []; d.contacts = new Map(); d.sites = new Map(); d.stop = false
    const job: EmailJob = { phase: 'companies', note: 'Scarico le aziende…', companies: 0, contacts: 0, sitesTotal: 0, sitesDone: 0, sitesFound: 0 }
    const show = (patch: Partial<EmailJob>) => { Object.assign(job, patch); setEmailJob({ ...job }) }
    show({})
    try {
      const contactsJob = people > 0 ? post<{ id: string | null; pollAfter?: number }>({ ...base, action: 'contacts_start' }) : Promise.resolve({ id: null, pollAfter: 5 })
      const { rows } = await post<{ rows: LeadOceanCompany[] }>({ ...base, action: 'export_rows' })
      d.companies = rows
      show({ phase: 'contacts', companies: rows.length, note: 'LeadOcean prepara le email delle persone…' })
      const started = await contactsJob
      if (started.id) {
        let after = started.pollAfter || 5
        for (let i = 0; i < 120 && !d.stop; i++) {
          await wait(after)
          const s = await post<{ status: string; rows: number | null; pollAfter: number; error: string | null; downloadUrl: string | null }>({ action: 'export_status', id: started.id })
          if (['failed', 'cancelled'].includes(s.status) && !s.rows) throw new Error(`LeadOcean non ha completato l'esportazione${s.error ? `: ${s.error}` : ''}.`)
          if (s.status === 'done' || ['failed', 'cancelled'].includes(s.status)) break
          show({ note: `LeadOcean prepara le email delle persone (${s.status}${s.rows ? `, ${format(s.rows)} finora` : ''})…` })
          after = Math.max(3, s.pollAfter || 5)
        }
        const { contacts } = await post<{ contacts: Record<string, CompanyContact> }>({ action: 'contacts_rows', id: started.id })
        d.contacts = new Map(Object.entries(contacts))
      }
      const domains = [...new Set(d.companies.map(c => cleanDomain(c.domain || '')).filter((x): x is string => !!x && !d.contacts.has(x)))]
      show({ phase: 'sites', contacts: d.contacts.size, sitesTotal: domains.length, note: 'Leggo i siti delle aziende rimaste senza email…' })
      // Due gruppi di siti insieme: il server ne legge fino a quattro per gruppo.
      let nextBatch = 0
      const worker = async () => {
        while (!d.stop && nextBatch < domains.length) {
          const batch = domains.slice(nextBatch, nextBatch + SITE_BATCH); nextBatch += SITE_BATCH
          try {
            const { emails } = await post<{ emails: Record<string, SiteEmail> }>({ action: 'site_emails', domains: batch })
            for (const [domain, found] of Object.entries(emails)) d.sites.set(domain, found)
          } catch { for (const domain of batch) d.sites.set(domain, { email: null, error: 'richiesta non riuscita' }) }
          show({ sitesDone: d.sites.size, sitesFound: [...d.sites.values()].filter(x => x.email).length })
        }
      }
      await Promise.all([worker(), worker()])
      show({ phase: 'done', note: d.stop ? 'Fermato: scarica quello che c\'è.' : 'Finito.' })
      downloadEmailCsv()
    } catch (err) {
      show({ phase: 'error', error: err instanceof Error ? err.message : 'Esportazione non riuscita.' })
    }
  }

  function submit(e: FormEvent) { e.preventDefault(); void run('search') }
  const extraGroups = (Object.keys(EXTRA_LABELS) as Array<keyof Extra>).filter(group => filters.extra[group].length)
  const disabled = !!busy || configured !== true
  if (!isAdmin) return <div className={styles.blocked}>Questa sezione è riservata agli amministratori.</div>
  return <main className={styles.page}>
    <header className={styles.hero}>
      <div><div className={styles.eyebrow}><span /> LEADOCEAN · EXPLORER</div><h1>Scopri chi c’è<br /><em>oltre l’orizzonte.</em></h1><p>Esplora aziende e professionisti in tutto il mondo. Descrivi cosa ti serve, controlla i filtri, scarica l’elenco.</p></div>
      <div className={styles.heroAside}><span>IL TUO PUNTO DI PARTENZA</span><strong>Un catalogo,<br />molte possibilità.</strong><small>Ricerca per settore, ruolo, azienda e paese.</small></div>
    </header>
    {configured === false && <div className={styles.setup} role="status"><strong>Collegamento da completare</strong><p>La connessione usata dall’assistente non è automaticamente disponibile nel CRM. Per attivare la ricerca live occorre configurare la chiave API LeadOcean sul server.</p></div>}

    <form className={styles.ask} onSubmit={makePlan}>
      <label htmlFor="leadocean-ask"><span>00 / DESCRIVI COSA CERCHI</span>Scrivi cosa ti serve, o incolla un elenco di categorie: preparo io la ricerca</label>
      <div className={styles.askRow}>
        <textarea id="leadocean-ask" rows={request.includes('\n') ? 8 : 2} value={request} onChange={e => setRequest(e.target.value)} maxLength={3000} placeholder={'Una frase: «pub e birrerie in Irlanda» · «agenzie viaggi tedesche che vendono l’Italia»\noppure un elenco di categorie, una per riga o separate da virgole: hamburger, pub, birreria, steakhouse…'} />
        <button className={styles.primary} type="submit" disabled={disabled || !request.trim() || (!planner && !parseKeywordList(request))}>{busy === 'plan' ? 'Preparo i filtri…' : 'Prepara la ricerca →'}</button>
      </div>
      <p className={styles.askHint}>Con un elenco cerco le aziende che usano <strong>almeno una</strong> delle parole, gratis e senza modello. Per un paese scrivi il codice nel campo «Paese» qui sotto (es. IT) prima di premere.</p>
      {!planner && configured && <p className={styles.askHint}>Manca la chiave OpenRouter sul server: le frasi non si possono interpretare, gli elenchi sì.</p>}
      {explanation && <p className={styles.askHint}>{explanation} Controlla i filtri qui sotto, togli quelli che non servono, poi conta o cerca.</p>}
    </form>

    <div className={styles.tabs} role="tablist" aria-label="Tipo di catalogo"><button role="tab" disabled={!!busy} aria-selected={kind === 'companies'} onClick={() => { setKind('companies'); resetResults() }}>Aziende <span>↗</span></button><button role="tab" disabled={!!busy} aria-selected={kind === 'people'} onClick={() => { setKind('people'); resetResults() }}>Persone <span>↗</span></button></div>
    <div className={styles.content}>
      <form className={styles.filters} onSubmit={submit}>
        <div className={styles.sectionTitle}><div><span>01 / RICERCA</span><h2>Definisci il tuo pubblico</h2></div><button type="button" className={styles.clear} onClick={() => { setFilters(empty); setExplanation(''); resetResults() }}>Azzera filtri</button></div>
        {extraGroups.length > 0 && <div className={styles.planChips}>
          {extraGroups.map(group => <div key={group}><h3>{EXTRA_LABELS[group]}</h3><div className={styles.suggestions}>{filters.extra[group].map(value => <button key={value} type="button" aria-pressed onClick={() => removeExtra(group, value)} title="Togli">✓ {value} ×</button>)}</div></div>)}
        </div>}
        <div className={styles.grid}>
          <label className={styles.wide}>{kind === 'companies' ? 'Altra parola chiave aziendale' : 'Nome o parole nel profilo'}<input value={filters.query} onChange={e => update('query', e.target.value)} placeholder={kind === 'companies' ? 'Es. tour operator' : 'Es. tourism, partnership…'} /></label>
          <label>Paese <small>codice ISO</small><input value={filters.country} maxLength={2} onChange={e => update('country', e.target.value.toUpperCase())} placeholder="Es. IT, FR, US" /></label>
          <label>Settore <small>cerca tra 534 categorie</small><input list="leadocean-industries" value={filters.industry} onChange={e => update('industry', e.target.value)} placeholder="Es. Travel Arrangements" /><datalist id="leadocean-industries">{industries.map(x => <option key={x} value={x} />)}</datalist></label>
          {kind === 'people' && <><label>Ruolo<input value={filters.title} onChange={e => update('title', e.target.value)} placeholder="Es. Partnership Manager" /></label><label>Paese sede aziendale <small>codice ISO, consigliato per le categorie</small><input value={filters.companyCountry} maxLength={2} onChange={e => update('companyCountry', e.target.value.toUpperCase())} placeholder="Es. IT, FR, US" /></label><label>Dominio aziendale<input value={filters.domain} onChange={e => update('domain', e.target.value)} placeholder="Es. azienda.com" /></label></>}
        </div>
        <fieldset className={styles.categoryPicker}>
          <legend>CATEGORIE TURISMO {filters.categories.length > 0 && <span>· {filters.categories.length} selezionate</span>}</legend>
          <p>Scorciatoie per il turismo: trovi aziende che corrispondono ad almeno una categoria{kind === 'people' ? ' e persone che lavorano in queste aziende' : ''}. Per tutto il resto usa «Descrivi cosa cerchi».</p>
          {LEADOCEAN_CATEGORY_GROUPS.map(group => <div className={styles.categoryGroup} key={group.label}><h3>{group.label}</h3><div className={styles.suggestions}>{group.categories.map(category => {
            const on = filters.categories.includes(category.id)
            return <button key={category.id} type="button" aria-pressed={on} onClick={() => toggleCategory(category.id)}>{on ? '✓ ' : '+ '}{category.label}</button>
          })}</div></div>)}
        </fieldset>
        <div className={styles.actions}><button className={styles.primary} type="submit" disabled={disabled}>{busy === 'search' ? 'Ricerca in corso…' : `Cerca ${kind === 'companies' ? 'aziende' : 'persone'} →`}</button><button className={styles.secondary} type="button" disabled={disabled} onClick={() => void run('count')}>{busy === 'count' ? 'Conteggio…' : 'Conta i risultati'}</button><p>Il conteggio è gratuito. La ricerca utilizza fino a 25 unità per pagina.</p></div>

        <div className={styles.exportBox}>
          <div className={styles.sectionTitle}><div><span>03 / SCARICA</span><h2>Esporta in CSV</h2></div></div>
          <p>{kind === 'companies' ? 'Aziende con sito, settore, città, paese, dipendenti e LinkedIn (massimo 5.000 per volta: oltre, dividi per paese).' : 'Persone con ruolo, azienda e fino a tre email con il loro stato di verifica (massimo 10.000). LeadOcean prepara il file in qualche minuto.'} Ogni riga costa un’unità LeadOcean.</p>
          <div className={styles.askRow}>
            <input type="number" min={1} max={kind === 'companies' ? 5000 : 10000} value={exportLimit} onChange={e => setExportLimit(e.target.value)} aria-label="Righe da esportare" />
            <button className={styles.secondary} type="button" disabled={disabled || (exporting?.status === 'running') || (!!exporting?.id && !exporting.downloadUrl && !['failed', 'cancelled', 'error'].includes(exporting.status))} onClick={() => void startExport()}>{exporting?.status === 'running' ? 'Preparo il CSV…' : 'Scarica CSV'}</button>
          </div>
          {exporting && <p className={styles.askHint} role="status">
            {exporting.kind === 'companies' && exporting.status === 'done' && `CSV scaricato${exporting.rows ? `: ${format(exporting.rows)} aziende` : ''}.`}
            {exporting.kind === 'people' && !exporting.downloadUrl && !['failed', 'cancelled', 'error'].includes(exporting.status) && `LeadOcean sta preparando il file (${exporting.status})${exporting.rows ? `: ${format(exporting.rows)} righe finora` : ''}…`}
            {exporting.downloadUrl && <a href={exporting.downloadUrl} target="_blank" rel="noreferrer">File pronto: scarica il CSV ↗</a>}
            {['failed', 'cancelled', 'error'].includes(exporting.status) && `Esportazione non riuscita${exporting.error ? `: ${exporting.error}` : ''}.`}
          </p>}
          {kind === 'companies' && <div className={styles.emailBox}>
            <h3>Con le email</h3>
            <p>LeadOcean non ha l’email delle aziende, solo quella delle persone che ci lavorano. Qui prendo una persona con email per azienda da LeadOcean e, per le altre, leggo l’email d’ufficio (info@, prenotazioni@…) sul loro sito. Nel CSV la colonna «fonte_email» dice da dove viene.</p>
            <div className={styles.askRow}>
              <button className={styles.primary} type="button" disabled={disabled || (!!emailJob && !['done', 'error'].includes(emailJob.phase))} onClick={() => void startEmailExport()}>Scarica con le email</button>
              {emailJob && !['done', 'error'].includes(emailJob.phase) && <button className={styles.secondary} type="button" onClick={() => { emailData.current.stop = true }}>Ferma e scarica</button>}
              {emailJob?.phase === 'done' && <button className={styles.secondary} type="button" onClick={downloadEmailCsv}>Scarica di nuovo</button>}
            </div>
            {emailJob && <div className={styles.askHint} role="status">
              {emailJob.phase === 'error' ? <>Non riuscito: {emailJob.error}</> : <>
                <div>{emailJob.note}</div>
                {emailJob.companies > 0 && <div>{format(emailJob.companies)} aziende · {format(emailJob.contacts)} con l’email di una persona (LeadOcean)</div>}
                {emailJob.sitesTotal > 0 && <>
                  <div>Siti letti: {format(emailJob.sitesDone)} su {format(emailJob.sitesTotal)} · email d’ufficio trovate: {format(emailJob.sitesFound)}</div>
                  <progress className={styles.progress} max={emailJob.sitesTotal} value={emailJob.sitesDone} />
                </>}
              </>}
            </div>}
          </div>}
        </div>
      </form>
      <section className={styles.results} aria-live="polite"><div className={styles.sectionTitle}><div><span>02 / RISULTATI</span><h2>{searched ? kind === 'companies' ? 'Aziende trovate' : 'Persone trovate' : 'Il tuo esploratore'}</h2></div>{total !== null && <div className={styles.total}><strong>{format(total)}</strong><small>risultati corrispondenti</small></div>}</div>
        {error && <p className={styles.alert} role="alert">{error}</p>}{warnings.map(w => <p className={styles.alert} key={w}>{w}</p>)}
        {importNote && <p className={styles.notice} role="status">{importNote}</p>}
        {facets.length > 0 && <div className={styles.facets}>
          <h3>In quali settori cadono i risultati</h3>
          <p>Togli quelli fuori tema: il conteggio si aggiorna subito.</p>
          <ul>{facets.map(f => <li key={f.value}><span>{f.value}</span><strong>{format(f.count)}</strong><button type="button" disabled={!!busy} onClick={() => void excludeIndustry(f.value)}>Escludi</button></li>)}</ul>
        </div>}
        {searched && kind === 'companies' && items.length > 0 && <div className={styles.bulk}>
          <label><input type="checkbox" checked={selected.size === items.length} onChange={e => setSelected(e.target.checked ? new Set(items.map((_, i) => i)) : new Set())} /> Seleziona tutte ({items.length})</label>
          <button className={styles.secondary} type="button" disabled={!!busy || selected.size === 0} onClick={() => void importSelected()}>{busy === 'import' ? 'Aggiungo…' : `Aggiungi ${selected.size || ''} a Tourism Intelligence`}</button>
        </div>}
        {!searched && <div className={styles.empty}><span>⌕</span><strong>Inizia a esplorare</strong><p>Descrivi cosa cerchi o scegli i filtri, conta i risultati, poi cerca o scarica il CSV.</p><small>Le categorie sono indicative: controlla il profilo e l’azienda prima di usarli.</small></div>}
        {searched && items.length === 0 && <div className={styles.empty}><strong>Nessun risultato in questa pagina</strong><p>Prova a modificare o ampliare i filtri.</p></div>}
        {searched && items.map((item, index) => { const website = safeUrl(item.domain, true), profile = safeUrl(item.linkedin); return <article className={styles.row} key={`${item.name}-${index}`}>
          {kind === 'companies' ? <input type="checkbox" className={styles.pick} aria-label={`Seleziona ${item.name}`} checked={selected.has(index)} onChange={() => setSelected(s => { const n = new Set(s); if (n.has(index)) n.delete(index); else n.add(index); return n })} /> : null}
          <div className={styles.avatar}>{(item.name || '?').slice(0, 1).toUpperCase()}</div><div className={styles.rowBody}><div className={styles.rowTop}><h3>{item.name || 'Nome non disponibile'}</h3><span>{[item.city, item.country].filter(Boolean).join(', ') || 'Località non disponibile'}</span></div><p className={styles.subtitle}>{kind === 'companies' ? item.industry || 'Settore non disponibile' : [item.title, item.company].filter(Boolean).join(' · ') || item.headline || 'Ruolo non disponibile'}</p>{item.description && <p className={styles.desc}>{item.description}</p>}<div className={styles.meta}>{item.employees != null && <span>{format(item.employees)} dipendenti</span>}{kind === 'people' && <span>{item.hasEmail ? `Email presente${item.emailStatus ? ` · ${item.emailStatus}` : ''}` : 'Email non indicata'}</span>}{website && <a href={website} target="_blank" rel="noreferrer">{item.domain} ↗</a>}{profile && <a href={profile} target="_blank" rel="noreferrer">LinkedIn ↗</a>}</div></div></article> })}
        {depthCapped && <p className={styles.alert}>Limite di profondità raggiunto: restringi la ricerca per vedere altre schede.</p>}
        {searched && cursor && <button className={styles.more} type="button" onClick={() => void run('search', true)} disabled={!!busy}>{busy === 'next' ? 'Caricamento…' : 'Pagina successiva →'}</button>}
      </section>
    </div>
  </main>
}
