'use client'

import { useCallback, useEffect, useState } from 'react'
import { useCRMContext } from '@/components/layout/CRMContext'
import { MarketingNav } from '@/components/marketing/MarketingNav'
import { apiFetch } from '@/lib/api'
import { createClient } from '@/lib/supabase'
import { GIFT_ACCESS_UNTIL_TEXT, GIFT_KIND_LABEL, GIFT_SEGMENTS, type GiftKind, type GiftSegment } from '@/lib/office/gift-campaign'

type Stats = {
  campaign: string
  counts: Record<string, number>
  without_code: number
  to_approve: number
  send_enabled: boolean
  from: string
  agent: { enabled: boolean; autopilot: boolean } | null
  recent: Array<{ id: string; kind: GiftKind; status: string; inbound_from: string | null; inbound_subject: string | null; inbound_text: string | null
    inbound_at: string | null; phone: string | null; reply_text: string | null; error: string | null; recipient: { name: string | null; email: string } | null }>
}

const STATUS_LABEL: Record<string, string> = {
  ready: 'Da inviare', sent: 'Inviata', replied: 'Hanno risposto', call: 'Da chiamare', not_interested: 'Non interessati', unsubscribed: 'Disiscritti', bounced: 'Non recapitate',
}
const MESSAGE_STATUS: Record<string, string> = {
  pending: 'Da approvare', approved: 'Approvata, parte a breve', sent: 'Risposta inviata', rejected: 'Non inviata', failed: 'Invio fallito', unknown: 'Esito incerto', skipped: 'Saltata', no_reply: 'Nessuna replica',
}

export default function GiftCampaignPage() {
  const { isAdmin, showToast } = useCRMContext()
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [csv, setCsv] = useState('')

  const load = useCallback(async () => {
    try {
      setStats(await apiFetch<Stats>('/api/gift-campaign'))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lettura non riuscita')
    }
  }, [])
  useEffect(() => { if (isAdmin) void load() }, [isAdmin, load])

  async function act(action: string, extra: Record<string, unknown> = {}, confirmText?: string) {
    if (busy || (confirmText && !window.confirm(confirmText))) return
    setBusy(action)
    try {
      const result = await apiFetch<Record<string, unknown>>('/api/gift-campaign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...extra }) })
      if (action === 'build') showToast(`Elenco pronto: ${result.inserted} nuovi destinatari (${result.candidates} in tutto).`)
      if (action === 'codes') {
        showToast(result.error ? String(result.error) : `Codici assegnati: ${result.assigned}. Senza codice: ${result.without_code}.`)
        if (!result.error) setCsv('')
      }
      if (action === 'mark_sent') showToast(`Segnati come inviati: ${result.marked}. Da ora l’agente legge le loro risposte.`)
      await load()
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Operazione non riuscita')
    } finally {
      setBusy(null)
    }
  }

  async function download(segment?: GiftSegment) {
    setBusy('export')
    try {
      const { data } = await createClient().auth.getSession()
      const response = await fetch(`/api/gift-campaign/export${segment ? `?categoria=${segment}` : ''}`, { headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}, cache: 'no-store' })
      if (!response.ok) throw new Error('Esportazione non riuscita')
      const url = URL.createObjectURL(await response.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = segment ? `newsletter-regalo-${segment}.csv` : 'newsletter-regalo-acumbamail.csv'
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Esportazione non riuscita')
    } finally {
      setBusy(null)
    }
  }

  async function readFile(file: File | undefined) {
    if (!file) return
    if (file.size > 2_000_000) return showToast('File troppo grande (massimo 2 MB).')
    setCsv(await file.text())
  }

  if (!isAdmin) {
    return (
      <div className="dash-content marketing-page">
        <MarketingNav />
        <div className="dash-card">La newsletter regalo è del titolare.</div>
      </div>
    )
  }

  const counts = stats?.counts || {}
  const ready = counts.ready || 0
  const withCode = Math.max(0, ready - (stats?.without_code || 0))

  return (
    <div className="dash-content marketing-page">
      <MarketingNav />
      <div className="marketing-header">
        <div>
          <div className="marketing-kicker">Marketing · Newsletter regalo</div>
          <h1>Le guide in regalo fino al {GIFT_ACCESS_UNTIL_TEXT}</h1>
          <p>Enti e aziende del turismo italiani ricevono un link personale che apre tutte le guide. Le email partono da Acumbamail; le risposte le legge l’agente «Risposte newsletter» e le repliche aspettano il tuo ok su Telegram.</p>
        </div>
      </div>

      {error && <div className="dash-card" role="alert">{error}</div>}

      <div className="dash-card">
        <h2>Numeri</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {Object.keys(STATUS_LABEL).map((key) => (
            <div key={key} style={{ minWidth: 120 }}>
              <div style={{ fontSize: 24, fontWeight: 600 }}>{counts[key] ?? '—'}</div>
              <div style={{ fontSize: 13, opacity: 0.7 }}>{STATUS_LABEL[key]}</div>
            </div>
          ))}
          <div style={{ minWidth: 120 }}>
            <div style={{ fontSize: 24, fontWeight: 600 }}>{stats?.to_approve ?? '—'}</div>
            <div style={{ fontSize: 13, opacity: 0.7 }}>Repliche da approvare</div>
          </div>
        </div>
        {stats && (
          <p style={{ fontSize: 13, opacity: 0.8, marginTop: 12 }}>
            Agente: {stats.agent ? (stats.agent.enabled ? `acceso${stats.agent.autopilot ? ', risponde da solo' : ', repliche da approvare'}` : 'spento (accendilo da Ufficio → Squadra)') : 'non ancora registrato (apri l’Ufficio una volta)'} ·
            Invio repliche: {stats.send_enabled ? `acceso, da ${stats.from}` : 'spento (GIFT_SEND_ENABLED su Railway)'}
          </p>
        )}
      </div>

      <div className="dash-card">
        <h2>1 · Prepara l’elenco</h2>
        <p>Enti italiani di Tourism Intelligence (senza strutture ricettive) ed espositori italiani delle fiere con un’email d’ufficio valida, senza PEC e senza chi si è disiscritto. Rilanciarlo aggiunge solo i nuovi, ad esempio le email trovate sui siti.</p>
        <button className="btn btn-primary" disabled={!!busy} onClick={() => act('build')}>{busy === 'build' ? 'Preparo…' : 'Prepara o aggiorna l’elenco'}</button>
      </div>

      <div className="dash-card">
        <h2>2 · Carica i codici</h2>
        <p>Crea il lotto in Speaqi (Partner → Codici prepagati: pass con le 10 guide, prezzo 0, «Accesso valido fino al» {GIFT_ACCESS_UNTIL_TEXT}, poi «Segna pagato»), scarica il CSV dei codici e caricalo qui. Ogni destinatario riceve un codice suo.</p>
        <input type="file" accept=".csv,text/csv,text/plain" onChange={(event) => void readFile(event.target.files?.[0])} />
        <textarea className="form-input" style={{ width: '100%', minHeight: 100, marginTop: 8 }} placeholder="…oppure incolla qui i codici (uno per riga)" value={csv} onChange={(event) => setCsv(event.target.value)} />
        <p style={{ fontSize: 13 }}>Pronti con il codice: <strong>{withCode}</strong> · senza codice: <strong>{stats?.without_code ?? '—'}</strong></p>
        <button className="btn btn-primary" disabled={!!busy || !csv.trim()} onClick={() => act('codes', { csv })}>{busy === 'codes' ? 'Assegno…' : 'Assegna i codici'}</button>
      </div>

      <div className="dash-card">
        <h2>3 · Invia con Acumbamail</h2>
        <p>Scarica il file (email, nome, link, codice, categoria) e importalo in Acumbamail; nel testo usa il campo «link» per il pulsante. Ogni gruppo ha la sua email: scarica un file per gruppo e fai un invio per gruppo. Imposta come indirizzo di risposta la casella Gmail collegata al CRM, altrimenti l’agente non vede le risposte. Dopo l’invio premi «Segna come inviata».</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" disabled={!!busy || !withCode} onClick={() => void download()}>{busy === 'export' ? 'Preparo…' : `Scarica tutto (${withCode})`}</button>
          {GIFT_SEGMENTS.map((s) => (
            <button key={s.key} className="btn" disabled={!!busy || !withCode} onClick={() => void download(s.key)}>{s.label}</button>
          ))}
          <button className="btn btn-primary" disabled={!!busy || !withCode}
            onClick={() => act('mark_sent', {}, `Segno come inviata la newsletter a ${withCode} destinatari con il codice. Fallo solo dopo l’invio da Acumbamail. Procedo?`)}>
            {busy === 'mark_sent' ? 'Segno…' : 'Segna come inviata'}
          </button>
        </div>
      </div>

      <div className="dash-card">
        <h2>Cosa rispondono</h2>
        {!stats?.recent.length && <p>Ancora nessuna risposta.</p>}
        {stats?.recent.map((m) => (
          <div key={m.id} style={{ borderTop: '1px solid #e5e7eb', padding: '10px 0' }}>
            <div style={{ fontSize: 13 }}>
              <strong>{GIFT_KIND_LABEL[m.kind] || m.kind}</strong> · {m.recipient?.name || m.recipient?.email || m.inbound_from} · {MESSAGE_STATUS[m.status] || m.status}
              {m.phone ? ` · 📞 ${m.phone}` : ''} {m.inbound_at ? `· ${new Date(m.inbound_at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
            </div>
            <div style={{ fontSize: 13, opacity: 0.8, whiteSpace: 'pre-wrap' }}>{String(m.inbound_text || '').slice(0, 400)}</div>
            {m.reply_text && <div style={{ fontSize: 13, marginTop: 6, whiteSpace: 'pre-wrap' }}><em>Replica:</em> {m.reply_text}</div>}
            {m.error && <div style={{ fontSize: 12, color: '#b45309' }}>{m.error}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}
