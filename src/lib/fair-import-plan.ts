/**
 * Espositori di BIT, FITUR, ITB e BMT → Tourism Intelligence + Fiere.
 *
 * Il piano e le righe da scrivere, senza rete: li usano lo script
 * (`npm run fairs:import`) e la rotta del CRM (`/api/trade-fair-exhibitors/import-fairs`),
 * cosi' le regole sono una sola. Un ente gia' nel catalogo non si modifica; una riga
 * di fiera aggiorna i dati del catalogo senza toccare stato, note, priorita' e richiami.
 */

import { scoreColumns, SosInput } from './opportunity-score'
import { slugifyExhibitor } from './trade-fair'
import {
  buildCatalogIndex,
  CatalogEntity,
  EntityType,
  FairDataset,
  mergeAcrossFairs,
  matchCatalog,
  MergedExhibitor,
} from './trade-fair-import'

export const FAIR_IMPORT_CHUNK = 200

export type FairPlan = {
  merged: MergedExhibitor
  entityId: string | null
  disposition: 'existing' | 'new' | 'review' | 'no_country'
  rule: string
  reviewIds: string[]
  sameAs?: FairPlan
}

export type FairImportPlan = {
  datasets: FairDataset[]
  plans: FairPlan[]
  /** Enti da creare, uno per nome e paese (gli altri con lo stesso nome si agganciano). */
  toCreate: FairPlan[]
  index: ReturnType<typeof buildCatalogIndex>
}

export function buildFairImportPlan(datasets: FairDataset[], catalog: CatalogEntity[]): FairImportPlan {
  const index = buildCatalogIndex(catalog)
  const plans: FairPlan[] = mergeAcrossFairs(datasets).map((m) => {
    const match = matchCatalog({ name: m.name, website: m.website, email: m.email, country: m.country?.code || null }, index)
    if (match.state === 'existing') return { merged: m, entityId: match.entityId, disposition: 'existing', rule: match.rule, reviewIds: [] }
    if (match.state === 'review') return { merged: m, entityId: null, disposition: 'review', rule: match.rule, reviewIds: match.entityIds }
    if (!m.country) return { merged: m, entityId: null, disposition: 'no_country', rule: 'country_unknown', reviewIds: [] }
    if (m.name.length < 2) return { merged: m, entityId: null, disposition: 'no_country', rule: 'name_too_short', reviewIds: [] }
    return { merged: m, entityId: null, disposition: 'new', rule: 'no_catalog_identity_found', reviewIds: [] }
  })
  // Due aziende nuove con lo stesso nome e paese sono lo stesso ente: la seconda si aggancia alla prima.
  const seen = new Map<string, FairPlan>()
  const toCreate: FairPlan[] = []
  for (const plan of plans.filter((p) => p.disposition === 'new')) {
    const key = `${plan.merged.country!.code}|${plan.merged.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`
    const first = seen.get(key)
    if (first) { plan.rule = 'same_name_as_new'; plan.sameAs = first; continue }
    seen.set(key, plan)
    toCreate.push(plan)
  }
  return { datasets, plans, toCreate, index }
}

export function planSummary(plan: FairImportPlan) {
  const count = (d: FairPlan['disposition']) => plan.plans.filter((p) => p.disposition === d).length
  const byType: Record<string, number> = {}
  for (const p of plan.toCreate) byType[p.merged.type] = (byType[p.merged.type] || 0) + 1
  return {
    fairs: plan.datasets.map((d) => ({ fair: d.fair, label: d.label, exhibitors: d.exhibitors.length })),
    companies: plan.plans.length,
    multi_fair: plan.plans.filter((p) => p.merged.fairs.length > 1).length,
    existing: count('existing'),
    to_create: plan.toCreate.length,
    review: count('review'),
    no_country: count('no_country'),
    new_by_type: byType,
  }
}

export const PLAN_REPORT_HEADER = ['nome', 'fiere', 'paese', 'base_paese', 'tipo', 'esito', 'regola', 'sito', 'email', 'candidati_catalogo']

export function planReportRows(plan: FairImportPlan) {
  return plan.plans.map((p) => [
    p.merged.name, p.merged.fairs.map((f) => f.fair).join(' + '), p.merged.country?.code || '', p.merged.country?.basis || '',
    p.merged.type, p.disposition, p.rule, p.merged.website || '', p.merged.email || '',
    p.reviewIds.map((id) => plan.index.byId.get(id)?.name).filter(Boolean).join(' | '),
  ])
}

/** Il record per `tourism_import`: ente NON verificato con una prova «import» dell'elenco. */
export function fairEntityRecord(plan: FairPlan, datasets: Map<string, FairDataset>, validTypes: Set<string>, today: string) {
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
      excerpt: `Elenco pubblico espositori (${labels.join(', ')}), acquisito il ${today}. Identità e classificazione da verificare.${trusted ? '' : ' Il paese è dedotto (' + country.basis + '), non pubblicato.'}`.slice(0, 2000),
      fields,
      method: 'import',
    },
  }
}

/** L'ente di ogni piano, con quelli agganciati a un nuovo con lo stesso nome. */
export function resolveSameAs(plans: FairPlan[]) {
  for (const p of plans) if (p.sameAs) p.entityId = p.sameAs.entityId
}

/**
 * Le righe di `trade_fair_exhibitors` per una fiera. `known` sono le righe gia' scritte
 * (per slug): il punteggio tiene conto di quello che il titolare ci ha messo a mano.
 */
export function fairRows(plan: FairImportPlan, fair: string, userId: string, known: Map<string, Record<string, unknown>>, now: string) {
  const used = new Set<string>()
  const records: Record<string, unknown>[] = []
  for (const p of plan.plans) {
    const entry = p.merged.fairs.find((f) => f.fair === fair)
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
      country: r.country_name || p.merged.country?.code || null,
      city: r.city,
      category: (r.category || (r.parent ? `Padiglione: ${r.parent}` : null))?.slice(0, 200) || null,
      description: r.description,
      website: p.merged.website || null,
      email: p.merged.email || null,
      phone: r.phone ? r.phone.slice(0, 60) : null,
      source_url: r.source_url,
    }
    const prior = known.get(slug) || {}
    records.push({
      ...input,
      user_id: userId,
      fair,
      slug,
      // Senza ente la chiave manca del tutto: un rilancio non deve staccare un collegamento gia' fatto.
      ...(p.entityId ? { entity_id: p.entityId } : {}),
      ...scoreColumns({ ...prior, ...input } as unknown as SosInput),
      updated_at: now,
    })
  }
  return records
}
