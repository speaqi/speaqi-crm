'use client'

import { useEffect, useState } from 'react'
import { apiFetch } from '@/lib/api'
import type { DistributionStats as Stats } from '@/lib/office/distribution-stats'
import styles from './ufficio.module.css'

type Response = Stats & { from_email: string; daily_cap: number; autopilot: boolean }

/** Il giro della distribuzione in numeri: dentro la scheda dell'agente in Squadra. */
export function DistributionStats({ refreshSignal }: { refreshSignal?: unknown }) {
  const [data, setData] = useState<Response | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    apiFetch<Response>('/api/office/distribution')
      .then((result) => { if (!cancelled) { setData(result); setError('') } })
      .catch((loadError) => { if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Numeri non disponibili') })
    return () => { cancelled = true }
  }, [refreshSignal])

  if (error) return <p className={styles.error}>{error}</p>
  if (!data) return <p className={styles.muted}>Leggo i numeri della distribuzione…</p>

  const { outreach, messages } = data
  return <div className={styles.distribution}>
    <dl>
      <div><dt>Inviate oggi</dt><dd>{messages.sent_today} / {data.daily_cap}</dd></div>
      <div><dt>Inviate in 7 giorni</dt><dd>{messages.sent_week}</dd></div>
      <div><dt>Da approvare</dt><dd>{messages.waiting_approval}</dd></div>
      <div><dt>Approvate in coda</dt><dd>{messages.approved}</dd></div>
      <div><dt>Aziende contattate</dt><dd>{outreach.total}</dd></div>
      <div><dt>Hanno risposto</dt><dd>{outreach.replied}</dd></div>
      <div><dt>In sequenza</dt><dd>{outreach.active}</dd></div>
      <div><dt>Non recapitate</dt><dd>{outreach.bounced}</dd></div>
    </dl>
    <p className={styles.muted}>
      Mittente {data.from_email} · {data.autopilot ? 'pilota automatico: le email partono senza approvazione' : 'pilota: ogni email aspetta il tuo «Approva e invia»'}
      {messages.failed + messages.unknown > 0 ? ` · ${messages.failed} fallite, ${messages.unknown} con esito incerto` : ''}
    </p>
    {data.blockers.length > 0 && <ul className={styles.blockers}>
      {data.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
    </ul>}
    {data.errors.length > 0 && <details>
      <summary>Ultimi errori d’invio</summary>
      <ul>{data.errors.map((row, index) => <li key={index}>{row.at ? new Date(row.at).toLocaleString('it-IT') + ' — ' : ''}{row.error}</li>)}</ul>
    </details>}
  </div>
}
