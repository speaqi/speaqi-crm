'use client'

import { useState } from 'react'
import { apiFetch } from '@/lib/api'
import { downloadCsv } from '@/components/fiere/shared'

type Summary = {
  fairs: { fair: string; label: string; exhibitors: number }[]
  companies: number
  multi_fair: number
  existing: number
  to_create: number
  review: number
  no_country: number
  new_by_type: Record<string, number>
}

type PlanResponse = { summary: Summary; header: string[]; rows: unknown[][] }

const post = <T,>(body: Record<string, unknown>) =>
  apiFetch<T>('/api/trade-fair-exhibitors/import-fairs', { method: 'POST', body: JSON.stringify(body) })

/**
 * Import delle fiere BIT, FITUR, ITB e BMT dal CRM, a passi brevi (rotta import-fairs):
 * prima «Controlla» (nessuna scrittura), poi «Importa». Le stesse regole di
 * `npm run fairs:import`: un ente gia' nel catalogo non si tocca, stato e note restano.
 */
export default function FairBatchImport({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [plan, setPlan] = useState<PlanResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [finished, setFinished] = useState(false)

  const say = (line: string) => setLog((prev) => [...prev, line])

  async function check() {
    setBusy(true); setError(null); setFinished(false); setLog([])
    try {
      setPlan(await post<PlanResponse>({ step: 'plan' }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Controllo non riuscito')
    } finally {
      setBusy(false)
    }
  }

  async function run() {
    if (!plan) return
    if (!window.confirm(`Importo ${plan.summary.companies} aziende: ${plan.summary.to_create} enti nuovi in Tourism Intelligence (non verificati) e una riga per fiera. Procedo?`)) return
    setBusy(true); setError(null); setLog([])
    try {
      let previous = Infinity
      for (;;) {
        const r = await post<{ created: number; duplicates: number; processed: number; remaining_before: number; remaining_after: number }>({ step: 'entities' })
        if (r.remaining_before === 0) break
        if (r.remaining_before >= previous) {
          say(`⚠️ ${r.remaining_before} enti non si ritrovano dopo la creazione: le loro righe entrano senza ente.`)
          break
        }
        previous = r.remaining_before
        say(`Enti: ${r.created} creati${r.duplicates ? `, ${r.duplicates} già presenti` : ''} · ne restano ${r.remaining_after}`)
        if (r.remaining_after <= 0) break
      }
      for (const f of plan.summary.fairs) {
        say(`${f.label}: scrivo le righe…`)
        const r = await post<{ inserted: number; updated: number; without_entity: number }>({ step: 'rows', fair: f.fair })
        say(`${f.label}: ${r.inserted} nuove, ${r.updated} aggiornate${r.without_entity ? `, ${r.without_entity} senza ente` : ''}`)
      }
      say('✅ Import finito.')
      setFinished(true)
      onDone()
    } catch (e) {
      setError(`${e instanceof Error ? e.message : 'Import non riuscito'} — si può rilanciare: riprende da dove si è fermato.`)
    } finally {
      setBusy(false)
    }
  }

  const s = plan?.summary
  return (
    <section className="fx-card">
      <strong>Importa le fiere BIT, FITUR, ITB e BMT</strong>
      <span className="fx-hint">
        Gli elenchi sono già nel CRM. «Controlla» non scrive niente: dice cosa succederebbe. «Importa» crea gli enti che mancano in Tourism Intelligence
        (non verificati) e una riga per fiera. Un ente già nel catalogo non si modifica; rilanciare non tocca stato, note e richiami.
      </span>
      {s ? (
        <div className="fx-hint" style={{ lineHeight: 1.6 }}>
          {s.fairs.map((f) => `${f.label}: ${f.exhibitors}`).join(' · ')}<br />
          <b>{s.companies}</b> aziende ({s.multi_fair} in più fiere) · <b>{s.existing}</b> già nel catalogo · <b>{s.to_create}</b> da creare ·
          {' '}{s.review} da rivedere · {s.no_country} senza paese (entrano solo nelle Fiere)
        </div>
      ) : null}
      {log.length ? <pre className="fx-hint" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{log.join('\n')}</pre> : null}
      {error ? <div style={{ color: '#b91c1c' }}>{error}</div> : null}
      <div className="fx-actions">
        <button className="btn btn-ghost btn-sm" type="button" onClick={check} disabled={busy}>{busy && !plan ? 'Controllo…' : s ? 'Ricontrolla' : 'Controlla'}</button>
        {plan ? (
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => downloadCsv('espositori-confronto.csv', plan.header, plan.rows)} disabled={busy}>⬇ Confronto in CSV</button>
        ) : null}
        {plan && !finished ? (
          <button className="btn btn-primary btn-sm" type="button" onClick={run} disabled={busy}>{busy ? 'Importo…' : 'Importa'}</button>
        ) : null}
        <button className="btn btn-ghost btn-sm" type="button" onClick={onClose} disabled={busy}>Chiudi</button>
      </div>
    </section>
  )
}
