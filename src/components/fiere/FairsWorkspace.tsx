'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useCRMContext } from '@/components/layout/CRMContext'
import { apiFetch } from '@/lib/api'
import ElencoTab from '@/components/fiere/ElencoTab'
import DestinazioniTab from '@/components/fiere/DestinazioniTab'
import MailingTab from '@/components/fiere/MailingTab'
import PianoTab from '@/components/fiere/PianoTab'
import FairBatchImport from '@/components/fiere/FairBatchImport'
import { downloadCsv, FAIR, FAIR_LABEL, TYPE_SHORT } from '@/components/fiere/shared'
import { effectivePriority, FairExhibitor, foreignDestinations, groupExhibitorsAcrossFairs, italianDestinations, tourOperators, PRIORITY_LABELS, STATUS_LABELS, summarize, TRADE_FAIRS, TTG_FLOOR_MAP, TTG_HOW_TO_GET_THERE } from '@/lib/trade-fair'
import type { OutreachState } from '@/lib/trade-fair-outreach'

type Tab = 'elenco' | 'italiane' | 'estere' | 'operatori' | 'piano' | 'mailing'

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'elenco', label: 'Espositori', hint: 'Tutti gli espositori: cerca, aggiorna lo stato, aggiungi note e porta i contatti nel CRM.' },
  { id: 'italiane', label: 'Destinazioni e territori italiani', hint: 'Enti, fondazioni, consorzi e aggregazioni che promuovono destinazioni e territori italiani, con elenco completo, stand e contatti.' },
  { id: 'estere', label: 'Destinazioni e territori esteri', hint: 'Enti, fondazioni, consorzi e aggregazioni che promuovono destinazioni e territori esteri, con elenco completo, stand e contatti.' },
  { id: 'operatori', label: 'Tour operator / DMC', hint: 'Operatori da valutare per la distribuzione delle mappe o l’acquisto in blocco da includere nei viaggi.' },
  { id: 'piano', label: 'Piano di visita', hint: 'In fiera: i migliori per padiglione e stand, giorno per giorno.' },
  { id: 'mailing', label: 'Mailing', hint: 'Prima o dopo la fiera: un\'email su misura per ogni espositore in linea con Speaqi.' },
]

export default function FairsWorkspace() {
  const { showToast } = useCRMContext()
  const [allRows, setRows] = useState<FairExhibitor[] | null>(null)
  const [fair, setFair] = useState<string>('all')
  const [loadError, setLoadError] = useState('')
  const [tab, setTab] = useState<Tab>('elenco')
  const [now, setNow] = useState(() => new Date())
  const [showImport, setShowImport] = useState(false)
  const [showBatch, setShowBatch] = useState(false)
  const [importText, setImportText] = useState('')
  const [importing, setImporting] = useState(false)

  const load = useCallback(async () => {
    try {
      const response = await apiFetch<{ exhibitors: FairExhibitor[] }>('/api/trade-fair-exhibitors?fair=all')
      setRows(response.exhibitors)
      setLoadError('')
      setNow(new Date())
      // Righe mai valutate (import o algoritmo nuovo): si calcola il punteggio una volta per fiera e si ricarica.
      const unscored = Array.from(new Set(response.exhibitors.filter((row) => !row.last_scored_at).map((row) => row.fair)))
      if (unscored.length) {
        Promise.all(unscored.map((slug) => apiFetch('/api/trade-fair-exhibitors/rescore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fair: slug }) })))
          .then(() => apiFetch<{ exhibitors: FairExhibitor[] }>('/api/trade-fair-exhibitors?fair=all'))
          .then((fresh) => setRows(fresh.exhibitors))
          .catch(() => undefined)
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Impossibile caricare gli espositori')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const onRowChange = useCallback((next: FairExhibitor) => {
    setRows((current) => (current || []).map((row) => (row.id === next.id ? next : row)))
  }, [])

  // «Tutte le fiere»: una riga per azienda con i tag delle fiere; con una fiera scelta, le sue righe.
  const rows = useMemo(() => {
    if (!allRows) return null
    return fair === 'all' ? groupExhibitorsAcrossFairs(allRows) : allRows.filter((row) => row.fair === fair)
  }, [allRows, fair])
  const fairCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const row of allRows || []) counts[row.fair] = (counts[row.fair] || 0) + 1
    return counts
  }, [allRows])
  // Piano di visita e mailing «sarò in fiera» parlano del TTG: restano su quella fiera.
  const ttgRows = useMemo(() => (allRows || []).filter((row) => row.fair === FAIR), [allRows])
  const fairMeta = TRADE_FAIRS.find((entry) => entry.slug === fair)
  const summary = useMemo(() => summarize(rows || [], now), [rows, now])
  const destinations = useMemo(() => foreignDestinations(rows || []), [rows])
  const italian = useMemo(() => italianDestinations(rows || []), [rows])
  const operators = useMemo(() => tourOperators(rows || []), [rows])
  const mailCount = useMemo(() => ttgRows.filter((r) => ((r.outreach || {}) as OutreachState).selected && !((r.outreach || {}) as OutreachState).sent_at).length, [rows])

  async function runImport() {
    if (fair === 'all') return showToast('Scegli prima la fiera a cui appartiene l\'elenco')
    if (!importText.trim()) return showToast("Incolla prima l'elenco")
    setImporting(true)
    try {
      const result = await apiFetch<{ created: number; updated: number; skipped: number }>('/api/trade-fair-exhibitors', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fair, text: importText }),
      })
      showToast(`Importati: ${result.created} nuovi, ${result.updated} aggiornati, ${result.skipped} scartati`)
      setImportText('')
      setShowImport(false)
      await load()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Impossibile importare')
    } finally {
      setImporting(false)
    }
  }

  function exportAll() {
    downloadCsv(`espositori-${fair}.csv`,
      ['Fiere', 'Priorità', 'Classe', 'Punteggio TTG', 'Azione consigliata', 'Espositore', 'Tipologia', 'Stato', 'Paese', 'Padiglione', 'Stand', 'Email', 'Telefono', 'Sito', 'Primo contatto', 'Prossimo richiamo', 'Note'],
      (rows || []).map((row) => [
        (row.fairs?.length ? row.fairs : [row.fair]).join(' + '), PRIORITY_LABELS[effectivePriority(row)], row.lead_class || 'Da qualificare', row.ttg_priority_score, row.recommended_action, row.name,
        TYPE_SHORT[row.organization_type || ''] || '', STATUS_LABELS[row.status], row.country, row.hall, row.stand, row.email, row.phone, row.website,
        row.contacted_at?.slice(0, 10), row.next_followup_at, row.notes.map((n) => n.text).join(' | '),
      ]))
  }

  const current = TABS.find((t) => t.id === tab)!
  const counts: Record<Tab, number | null> = { elenco: summary.total, italiane: italian.length, estere: destinations.length, operatori: operators.length, piano: null, mailing: mailCount || null }

  return (
    <div className="fx-page">
      <div className="fx-wrap">
        <header className="fx-head">
          <div>
            <h2 className="fx-title">🎪 {fairMeta ? fairMeta.label : 'Tutte le fiere'}</h2>
            <p className="fx-sub">{summary.total} {fair === 'all' ? 'aziende' : 'espositori'} · {summary.toContact} da contattare · {summary.contacted} già contattati{summary.overdue ? ` · ${summary.overdue} richiami scaduti` : ''}</p>
          </div>
          <details className="fx-menu">
            <summary className="btn btn-ghost btn-sm">Altro ▾</summary>
            <div className="fx-menu-pop">
              <a href={TTG_FLOOR_MAP} target="_blank" rel="noopener noreferrer">🗺️ Mappa dei padiglioni</a>
              <a href={TTG_HOW_TO_GET_THERE} target="_blank" rel="noopener noreferrer">🚇 Come arrivare in fiera</a>
              <button type="button" onClick={exportAll} disabled={!rows?.length}>⬇ Esporta tutto in CSV</button>
              <button type="button" onClick={() => { setShowBatch(true); setShowImport(false) }}>⬆ Importa le fiere (BIT, FITUR, ITB, BMT)</button>
              <button type="button" onClick={() => { setShowImport((v) => !v); setShowBatch(false) }}>⬆ Importa un elenco</button>
            </div>
          </details>
        </header>

        <nav className="fx-tabs" role="tablist" aria-label="Fiera" style={{ flexWrap: 'wrap' }}>
          <button type="button" role="tab" className="fx-tab" aria-selected={fair === 'all'} onClick={() => setFair('all')}>
            Tutte le fiere{allRows ? <span className="fx-count">{groupExhibitorsAcrossFairs(allRows).length}</span> : null}
          </button>
          {TRADE_FAIRS.map((entry) => (
            <button key={entry.slug} type="button" role="tab" className="fx-tab" aria-selected={fair === entry.slug} onClick={() => setFair(entry.slug)}>
              {entry.short}{fairCounts[entry.slug] ? <span className="fx-count">{fairCounts[entry.slug]}</span> : null}
            </button>
          ))}
        </nav>

        {showBatch ? <FairBatchImport onDone={load} onClose={() => setShowBatch(false)} /> : null}

        {showImport ? (
          <section className="fx-card">
            <strong>Importa gli espositori</strong>
            <span className="fx-hint">Incolla una tabella (Excel, CSV o copiata dal sito) con intestazione: Espositore, Paese, Categoria, Padiglione, Stand, Sito, Email, Telefono. Reimportare aggiorna i dati ma non tocca stato, note e richiami.</span>
            <textarea className="fi" rows={6} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={'Espositore;Paese;Categoria;Stand\nHotel Sole;Italia;Hotel e resort;B12'} />
            <div className="fx-actions">
              <button className="btn btn-primary btn-sm" type="button" onClick={runImport} disabled={importing}>{importing ? 'Importo…' : 'Importa'}</button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setShowImport(false)}>Chiudi</button>
            </div>
          </section>
        ) : null}

        <nav className="fx-tabs" role="tablist" aria-label="Sezioni">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" className="fx-tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}{counts[t.id] !== null ? <span className="fx-count">{counts[t.id]}</span> : null}
            </button>
          ))}
        </nav>
        <p className="fx-hint" style={{ marginTop: -6 }}>{current.hint}{tab === 'piano' || tab === 'mailing' ? ' Valgono solo per il TTG 2026.' : ''}</p>

        {loadError ? <div style={{ color: '#b91c1c' }}>{loadError}</div> : null}
        {rows === null && !loadError ? <div className="fx-empty">Caricamento…</div> : null}
        {rows && rows.length === 0 ? <div className="fx-card fx-empty">Nessun espositore ancora: usa «Altro → Importa un elenco».</div> : null}

        {rows && rows.length > 0 && tab === 'elenco' ? <ElencoTab rows={rows} now={now} showToast={showToast} onRowChange={onRowChange} /> : null}
        {rows && rows.length > 0 && tab === 'italiane' ? <DestinazioniTab key="italiane" scope="italiane" rows={italian} now={now} showToast={showToast} onRowChange={onRowChange} onReload={load} /> : null}
        {rows && rows.length > 0 && tab === 'estere' ? <DestinazioniTab key="estere" scope="estere" rows={destinations} now={now} showToast={showToast} onRowChange={onRowChange} onReload={load} /> : null}
        {rows && rows.length > 0 && tab === 'operatori' ? <DestinazioniTab key="operatori" scope="operatori" rows={operators} now={now} showToast={showToast} onRowChange={onRowChange} onReload={load} /> : null}
        {ttgRows.length > 0 && tab === 'piano' ? <PianoTab rows={ttgRows} showToast={showToast} onRowChange={onRowChange} /> : null}
        {ttgRows.length > 0 && tab === 'mailing' ? <MailingTab rows={ttgRows} now={now} showToast={showToast} onRowChange={onRowChange} onReload={load} /> : null}
      </div>
    </div>
  )
}
