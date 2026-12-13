/**
 * Espositori di BIT, FITUR, ITB e BMT → Tourism Intelligence + Fiere.
 *
 * Legge scripts/data/fairs/<fiera>.json (li scrive `python3 -I scripts/fairs/fetch_fairs.py`)
 * e per ogni azienda:
 *   1. la ritrova nel catalogo (stesso dominio proprio, oppure stesso nome e paese)
 *      oppure, se manca e il paese e' noto, la crea come ente NON verificato;
 *   2. scrive una riga per fiera in `trade_fair_exhibitors` (il «tag» e' la fiera),
 *      collegata all'ente con `entity_id`. Un'azienda in due fiere = un ente, due righe.
 *
 *   npm run fairs:import                       # prova a secco: report e CSV in backups/fairs/
 *   npm run fairs:import -- --apply --email tu@dominio.it --password '***'
 *   npm run fairs:import -- --apply --fairs bit-2027,bmt-2026 ...
 *
 * Gira con l'accesso del titolare (come `tourism_import`): le scritture passano dalle
 * stesse regole e dalla RLS dell'app. Rilanciarlo e' sicuro: gli enti si ritrovano,
 * le righe di fiera si aggiornano nei dati di catalogo senza toccare stato, note,
 * priorita' e richiami. Un ente gia' nel catalogo non viene modificato.
 */

import fs from 'node:fs'
import path from 'node:path'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { scoreColumns, SosInput } from '../../src/lib/opportunity-score'
import { slugifyExhibitor } from '../../src/lib/trade-fair'
import {
  buildCatalogIndex,
  CatalogEntity,
  EntityType,
  FairDataset,
  mergeAcrossFairs,
  matchCatalog,
  MergedExhibitor,
} from '../../src/lib/trade-fair-import'

const DATA_DIR = path.join(__dirname, '..', 'data', 'fairs')
const REPORT_DIR = path.join(process.cwd(), 'backups', 'fairs')
const CHUNK = 200

type Args = { apply: boolean; email: string; password: string; fairs: string[] }

function parseArgs(argv: string[]): Args {
  const args: Args = { apply: false, email: process.env.FAIRS_EMAIL || '', password: process.env.FAIRS_PASSWORD || '', fairs: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--apply') args.apply = true
    else if (arg === '--email') args.email = argv[++i]
    else if (arg === '--password') args.password = argv[++i]
    else if (arg === '--fairs') args.fairs = argv[++i].split(',').map((x) => x.trim()).filter(Boolean)
    else if (arg === '--help') {
      console.log('Uso: npm run fairs:import -- [--fairs bit-2027,fitur-2027,...] [--apply --email EMAIL --password PASSWORD]')
      process.exit(0)
    } else throw new Error(`Opzione sconosciuta: ${arg}`)
  }
  return args
}

function readEnv() {
  const env: Record<string, string | undefined> = { ...process.env }
  const envPath = path.join(process.cwd(), '.env.local')
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      if (!line.includes('=') || line.trim().startsWith('#')) continue
      const sep = line.indexOf('=')
      const key = line.slice(0, sep).trim()
      if (env[key]) continue
      env[key] = line.slice(sep + 1).trim().replace(/^["']|["']$/g, '')
    }
  }
  return env
}

function csvCell(value: unknown) {
  const text = String(value ?? '')
  return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`
}

function writeCsv(file: string, header: string[], rows: unknown[][]) {
  fs.mkdirSync(REPORT_DIR, { recursive: true })
  fs.writeFileSync(path.join(REPORT_DIR, file), '﻿' + [header.map(csvCell).join(';'), ...rows.map((r) => r.map(csvCell).join(';'))].join('\n'))
}

function loadDatasets(only: string[]): FairDataset[] {
  const files = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')).sort()
  const sets = files.map((f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')) as FairDataset)
  const picked = only.length ? sets.filter((s) => only.includes(s.fair)) : sets
  if (only.length && picked.length !== only.length) throw new Error(`Fiere non trovate in ${DATA_DIR}: ${only.filter((x) => !picked.some((s) => s.fair === x)).join(', ')}`)
  return picked
}

async function loadCatalog(supabase: SupabaseClient): Promise<CatalogEntity[]> {
  const rows: CatalogEntity[] = []
  let last = '00000000-0000-0000-0000-000000000000'
  for (;;) {
    const { data, error } = await supabase
      .from('tourism_entities')
      .select('id,name,country_code,website,aliases')
      .eq('kind', 'organization')
      .gt('id', last)
      .order('id', { ascending: true })
      .limit(1000)
    if (error) throw error
    if (!data?.length) break
    rows.push(...(data as CatalogEntity[]))
    last = data[data.length - 1].id
    if (data.length < 1000) break
  }
  return rows
}

type Plan = {
  merged: MergedExhibitor
  entityId: string | null
  disposition: 'existing' | 'new' | 'review' | 'no_country'
  rule: string
  reviewIds: string[]
}

function entityRecord(plan: Plan, datasets: Map<string, FairDataset>, validTypes: Set<string>) {
  const m = plan.merged
  const type: EntityType | 'other' = validTypes.has(m.type) ? m.type : 'other'
  const labels = m.fairs.map((f) => datasets.get(f.fair)?.label || f.fair)
  const country = m.country!
  const trusted = country.basis === 'source' || country.basis === 'domain'
  const fields = ['name', ...(trusted ? ['country_code'] : []), ...(type !== 'other' ? ['type_code'] : []), ...(m.website ? ['website'] : []), ...(m.email ? ['email'] : [])]
  const first = m.fairs[0]
  const external: Record<string, string> = {}
  for (const f of m.fairs) if (f.row.source_id) external[f.fair.replace(/-/g, '_')] = f.row.source_id
  return {
    kind: 'organization',
    name: m.name,
    country_code: country.code,
    type_code: type,
    website: m.website,
    email: m.email,
    phone: m.phone ? m.phone.slice(0, 80) : null,
    aliases: [],
    external_ids: external,
    details: {
      description: `Espositore ${labels.join(', ')}. ${m.fairs.map((f) => f.row.category).filter(Boolean).join(' · ')}`.trim().slice(0, 1500),
      acquisition: {
        source: `fair:${m.fairs.map((f) => f.fair).join('+')}`,
        classification_rule: m.rule,
        country_basis: country.basis,
        country_assumed: !trusted,
        self_reported: true,
      },
    },
    evidence: {
      source_url: first.row.source_url,
      title: `${labels[0]} — ${m.name}`.slice(0, 300),
      excerpt: `Elenco pubblico espositori (${labels.join(', ')}), acquisito il ${new Date().toISOString().slice(0, 10)}. Identità e classificazione da verificare.${trusted ? '' : ' Il paese è dedotto (' + country.basis + '), non pubblicato.'}`.slice(0, 2000),
      fields,
      method: 'import',
    },
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const datasets = loadDatasets(args.fairs)
  const byFair = new Map(datasets.map((d) => [d.fair, d]))
  const merged = mergeAcrossFairs(datasets)
  console.log(`Fiere: ${datasets.map((d) => `${d.fair} (${d.exhibitors.length})`).join(', ')}`)
  console.log(`Aziende uniche: ${merged.length} · in più fiere: ${merged.filter((m) => m.fairs.length > 1).length}`)

  const env = readEnv()
  const url = env.NEXT_PUBLIC_SUPABASE_URL
  const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anon) throw new Error('Mancano NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY (.env.local)')
  if (!args.email || !args.password) {
    throw new Error('Serve l\'accesso del titolare anche per la prova a secco (legge il catalogo): --email e --password, oppure FAIRS_EMAIL / FAIRS_PASSWORD')
  }
  const supabase = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: auth, error: authError } = await supabase.auth.signInWithPassword({ email: args.email, password: args.password })
  if (authError || !auth.user) throw new Error(`Accesso non riuscito: ${authError?.message}`)
  const userId = auth.user.id

  const { data: taxonomy, error: taxonomyError } = await supabase.from('tourism_taxonomy').select('code')
  if (taxonomyError) throw taxonomyError
  const validTypes = new Set((taxonomy || []).map((t: { code: string }) => t.code))

  const catalog = await loadCatalog(supabase)
  const index = buildCatalogIndex(catalog)
  console.log(`Catalogo: ${catalog.length} organizzazioni`)

  const plans: Plan[] = merged.map((m) => {
    const match = matchCatalog({ name: m.name, website: m.website, email: m.email, country: m.country?.code || null }, index)
    if (match.state === 'existing') return { merged: m, entityId: match.entityId, disposition: 'existing', rule: match.rule, reviewIds: [] }
    if (match.state === 'review') return { merged: m, entityId: null, disposition: 'review', rule: match.rule, reviewIds: match.entityIds }
    if (!m.country) return { merged: m, entityId: null, disposition: 'no_country', rule: 'country_unknown', reviewIds: [] }
    if (m.name.length < 2) return { merged: m, entityId: null, disposition: 'no_country', rule: 'name_too_short', reviewIds: [] }
    return { merged: m, entityId: null, disposition: 'new', rule: 'no_catalog_identity_found', reviewIds: [] }
  })

  // Due aziende nuove con lo stesso nome e paese sono lo stesso ente: la seconda si aggancia alla prima.
  const seenNew = new Map<string, Plan>()
  const toCreate: Plan[] = []
  for (const plan of plans.filter((p) => p.disposition === 'new')) {
    const key = `${plan.merged.country!.code}|${plan.merged.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`
    const first = seenNew.get(key)
    if (first) { plan.disposition = 'new'; plan.rule = 'same_name_as_new'; (plan as Plan & { sameAs?: Plan }).sameAs = first; continue }
    seenNew.set(key, plan)
    toCreate.push(plan)
  }

  const count = (d: Plan['disposition']) => plans.filter((p) => p.disposition === d).length
  console.log(`Già nel catalogo: ${count('existing')} · da creare: ${toCreate.length} · da rivedere: ${count('review')} · senza paese: ${count('no_country')}`)
  const typeCounts: Record<string, number> = {}
  for (const p of toCreate) typeCounts[p.merged.type] = (typeCounts[p.merged.type] || 0) + 1
  console.log('Nuovi per tipo:', JSON.stringify(typeCounts))

  const reportRows = plans.map((p) => [p.merged.name, p.merged.fairs.map((f) => f.fair).join(' + '), p.merged.country?.code || '', p.merged.country?.basis || '', p.merged.type, p.disposition, p.rule, p.merged.website || '', p.merged.email || '', p.reviewIds.map((id) => index.byId.get(id)?.name).filter(Boolean).join(' | ')])
  writeCsv('espositori-confronto.csv', ['nome', 'fiere', 'paese', 'base_paese', 'tipo', 'esito', 'regola', 'sito', 'email', 'candidati_catalogo'], reportRows)
  console.log(`Report: ${path.join(REPORT_DIR, 'espositori-confronto.csv')}`)

  if (!args.apply) {
    console.log('\nProva a secco: nessuna scrittura. Aggiungi --apply per importare.')
    return
  }

  // 1) Enti nuovi (tourism_import, a blocchi, come l'import TTG).
  let created = 0
  let duplicates = 0
  for (let i = 0; i < toCreate.length; i += CHUNK) {
    const chunk = toCreate.slice(i, i + CHUNK)
    const { data, error } = await supabase.rpc('tourism_import', { p_records: chunk.map((p) => entityRecord(p, byFair, validTypes)), p_relations: [] })
    if (error) throw new Error(`tourism_import (blocco ${i / CHUNK + 1}): ${error.message}`)
    const ids: string[] = data.ids
    chunk.forEach((p, k) => { p.entityId = ids[k] })
    created += data.created
    duplicates += data.duplicates
    process.stdout.write(`\rEnti: ${Math.min(i + CHUNK, toCreate.length)}/${toCreate.length}`)
  }
  for (const p of plans) {
    const same = (p as Plan & { sameAs?: Plan }).sameAs
    if (same) p.entityId = same.entityId
  }
  console.log(`\nEnti creati: ${created} · già presenti (stesso nome e paese): ${duplicates}`)

  // 2) Una riga per fiera, collegata all'ente.
  let inserted = 0
  let updated = 0
  for (const dataset of datasets) {
    const { data: existing, error } = await supabase
      .from('trade_fair_exhibitors')
      .select('slug,status,contact_person,sos_manual,ttg_flags,meeting_outcome')
      .eq('user_id', userId)
      .eq('fair', dataset.fair)
      .limit(20000)
    if (error) throw error
    const known = new Map<string, Record<string, unknown>>((existing || []).map((r: Record<string, unknown>) => [String(r.slug), r]))
    const used = new Set<string>()
    const now = new Date().toISOString()
    const records: Record<string, unknown>[] = []
    for (const plan of plans) {
      const entry = plan.merged.fairs.find((f) => f.fair === dataset.fair)
      if (!entry) continue
      const r = entry.row
      let slug = slugifyExhibitor(r.name)
      if (!slug) continue
      if (used.has(slug)) slug = slugifyExhibitor(`${r.name} ${r.stand || r.source_id || used.size}`)
      if (used.has(slug)) continue
      used.add(slug)
      const input: Record<string, unknown> = {
        name: r.name.slice(0, 200),
        stand: r.stand,
        hall: r.hall,
        country: r.country_name || plan.merged.country?.code || null,
        city: r.city,
        category: (r.category || (r.parent ? `Padiglione: ${r.parent}` : null))?.slice(0, 200) || null,
        description: r.description,
        website: plan.merged.website || null,
        email: plan.merged.email || null,
        phone: r.phone ? r.phone.slice(0, 60) : null,
        source_url: r.source_url,
      }
      const prior = known.get(slug) || {}
      records.push({
        ...input,
        user_id: userId,
        fair: dataset.fair,
        slug,
        // Senza ente la chiave manca del tutto: un rilancio non deve staccare un collegamento gia' fatto.
        ...(plan.entityId ? { entity_id: plan.entityId } : {}),
        ...scoreColumns({ ...prior, ...input } as unknown as SosInput),
        updated_at: now,
      })
    }
    // PostgREST vuole le stesse chiavi in ogni riga di un blocco: righe con ente e senza ente vanno separate.
    for (const group of [records.filter((r) => 'entity_id' in r), records.filter((r) => !('entity_id' in r))]) {
      for (let i = 0; i < group.length; i += CHUNK) {
        const { error: upsertError } = await supabase.from('trade_fair_exhibitors').upsert(group.slice(i, i + CHUNK), { onConflict: 'user_id,fair,slug' })
        if (upsertError) throw new Error(`${dataset.fair}: ${upsertError.message}`)
      }
    }
    const fresh = records.filter((r) => !known.has(String(r.slug))).length
    inserted += fresh
    updated += records.length - fresh
    console.log(`${dataset.fair}: ${fresh} nuovi, ${records.length - fresh} aggiornati`)
  }
  console.log(`Righe di fiera: ${inserted} nuove, ${updated} aggiornate.`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
