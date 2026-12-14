/**
 * Espositori di BIT, FITUR, ITB e BMT → Tourism Intelligence + Fiere, dal terminale.
 * Lo stesso import si fa dal CRM: Tourism Intelligence → Fiere → Altro → «Importa le fiere».
 *
 * Legge scripts/data/fairs/<fiera>.json (li scrive `python3 -I scripts/fairs/fetch_fairs.py`)
 * e per ogni azienda:
 *   1. la ritrova nel catalogo (stesso dominio proprio, oppure stesso nome e paese)
 *      oppure, se manca e il paese e' noto, la crea come ente NON verificato;
 *   2. scrive una riga per fiera in `trade_fair_exhibitors` (il «tag» e' la fiera),
 *      collegata all'ente con `entity_id`. Un'azienda in due fiere = un ente, due righe.
 *
 *   npm run fairs:import -- --email tu@dominio.it --password '***'          # prova a secco
 *   npm run fairs:import -- --apply --email tu@dominio.it --password '***'
 *   npm run fairs:import -- --apply --fairs bit-2027,bmt-2026 ...
 *
 * Regole in src/lib/fair-import-plan.ts e src/lib/server/fair-import.ts (le stesse del CRM).
 */

import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'
import type { FairDataset } from '../../src/lib/trade-fair-import'
import { PLAN_REPORT_HEADER, planReportRows, planSummary } from '../../src/lib/fair-import-plan'
import { createFairEntities, loadFairPlan, writeFairRows } from '../../src/lib/server/fair-import'

const DATA_DIR = path.join(__dirname, '..', 'data', 'fairs')
const REPORT_DIR = path.join(process.cwd(), 'backups', 'fairs')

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
      console.log('Uso: npm run fairs:import -- [--fairs bit-2027,fitur-2027,...] [--apply] --email EMAIL --password PASSWORD')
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

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const datasets = loadDatasets(args.fairs)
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

  const plan = await loadFairPlan(supabase, datasets)
  const s = planSummary(plan)
  console.log(`Fiere: ${s.fairs.map((f) => `${f.fair} (${f.exhibitors})`).join(', ')}`)
  console.log(`Aziende uniche: ${s.companies} · in più fiere: ${s.multi_fair}`)
  console.log(`Già nel catalogo: ${s.existing} · da creare: ${s.to_create} · da rivedere: ${s.review} · senza paese: ${s.no_country}`)
  console.log('Nuovi per tipo:', JSON.stringify(s.new_by_type))
  writeCsv('espositori-confronto.csv', PLAN_REPORT_HEADER, planReportRows(plan))
  console.log(`Report: ${path.join(REPORT_DIR, 'espositori-confronto.csv')}`)

  if (!args.apply) {
    console.log('\nProva a secco: nessuna scrittura. Aggiungi --apply per importare.')
    return
  }
  const entities = await createFairEntities(supabase, plan, Infinity, (done, total) => process.stdout.write(`\rEnti: ${done}/${total}`))
  console.log(`\nEnti creati: ${entities.created} · già presenti (stesso nome e paese): ${entities.duplicates}`)
  for (const dataset of datasets) {
    const r = await writeFairRows(supabase, plan, dataset.fair, auth.user.id)
    console.log(`${dataset.fair}: ${r.inserted} nuovi, ${r.updated} aggiornati, ${r.without_entity} senza ente`)
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
