'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCRMContext } from '@/components/layout/CRMContext'
import { MarketingNav } from '@/components/marketing/MarketingNav'
import { apiFetch } from '@/lib/api'
import { buildDistributionMessage, type Language } from '@/lib/office/distribution-outreach'
import {
  PLACEHOLDERS, defaultTemplate, replyRate, validateTemplate, versionKey,
  type EmailTemplate, type PlaceholderName, type VersionStats,
} from '@/lib/office/distribution-templates'
import { guidePackagePriceList } from '@/lib/guide-packages'

type TemplateRow = {
  id: string; offer: 'packages'; language: Language; step: number; version: number
  subject: string | null; body: string; note: string | null; active: boolean; created_at: string; activated_at: string | null
}
type ReplyRow = {
  outreach_id: string; name: string; email: string; contact_id: string | null; language: string | null
  kind: string; at: string; subject: string | null; text: string | null; step: number; template_id: string | null
}
type SimEmail = {
  entity_id: string; name: string; email: string; type_code: string | null; website: string | null; guide_slug: string | null
  guides: string[]; national: boolean; offer: string; segment: string; language: string; tier: string; score: number
  template_id: string | null; subject: string; body: string; sends: string
}
type Simulation = {
  emails: SimEmail[]; skipped: string[]; pool: number; rows: number; limit: number; send_enabled: boolean; profiles: boolean
  agent: { enabled: boolean | null; autopilot: boolean; daily_new: number; packages: boolean; foreign: boolean; abroad: boolean }
}

const OFFER_LABEL: Record<string, string> = { packages: 'Pacchetti', resale: 'Rivendita 20%', abroad: 'Guide estere' }
const TYPE_LABEL: Record<string, string> = { tour_operator: 'Tour operator', dmc: 'DMC', travel_agency: 'Agenzia', ota: 'OTA', property_manager: 'Property manager' }

type Payload = { templates: TemplateRow[]; stats: Record<string, VersionStats>; replies: ReplyRow[]; contacted: number; unavailable: boolean }

const STEPS = [
  { step: 1, label: '1 · Primo contatto', when: 'giorno 0' },
  { step: 2, label: '2 · Promemoria', when: '+4 giorni lavorativi, nello stesso thread' },
  { step: 3, label: '3 · Ultima email', when: '+6 giorni lavorativi, nello stesso thread' },
] as const

const KIND_LABEL: Record<string, { label: string; cls: string }> = {
  reply: { label: 'Ha risposto', cls: 'pe-kind-reply' },
  not_interested: { label: 'Non interessato', cls: 'pe-kind-no' },
  unsubscribe: { label: 'Non ricontattare', cls: 'pe-kind-no' },
  bounce: { label: 'Non recapitata', cls: 'pe-kind-bounce' },
}

const SAMPLE_HOOK: Record<Language, string> = {
  it: 'Ho visto che Viaggi Rossi organizza tour di gruppo a Roma e in Campania per clienti italiani e stranieri.',
  en: 'I saw that Viaggi Rossi runs group tours in Rome and Campania for Italian and international travellers.',
}

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')

export default function PartnerEmailsPage() {
  const { isAdmin, showToast } = useCRMContext()
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState('')
  const [language, setLanguage] = useState<Language>('it')
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [draft, setDraft] = useState<EmailTemplate>({ subject: '', body: '' })
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [withHook, setWithHook] = useState(true)
  const [replyFilter, setReplyFilter] = useState<'all' | 'reply' | 'no'>('all')
  const [openReply, setOpenReply] = useState<string | null>(null)
  const [sim, setSim] = useState<Simulation | null>(null)
  const [simLoading, setSimLoading] = useState(false)
  const [openSim, setOpenSim] = useState<string | null>(null)

  async function simulate() {
    setSimLoading(true)
    try {
      setSim(await apiFetch<Simulation>('/api/distribution/simulation'))
      setOpenSim(null)
    } catch (simError) {
      showToast(simError instanceof Error ? simError.message : 'Simulazione non riuscita')
    } finally {
      setSimLoading(false)
    }
  }
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      setData(await apiFetch<Payload>('/api/distribution/templates'))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossibile caricare i testi')
    }
  }, [])
  useEffect(() => { if (isAdmin) void load() }, [isAdmin, load])

  const versions = useMemo(() => (data?.templates || []).filter((t) => t.language === language && t.step === step), [data, language, step])
  const active = versions.find((t) => t.active) || null
  const current: EmailTemplate = active ? { subject: active.subject, body: active.body } : defaultTemplate('packages', language, step)

  // Cambiando lingua o email (o dopo un salvataggio) l'editor riparte dal testo in uso.
  useEffect(() => {
    setDraft({ subject: current.subject || '', body: current.body })
    setNote('')
  }, [language, step, active?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = draft.body !== current.body || (step === 1 && (draft.subject || '') !== (current.subject || ''))
  const errors = useMemo(() => validateTemplate({ step, subject: draft.subject, body: draft.body }), [step, draft])

  const preview = useMemo(() => {
    const firstActive = (data?.templates || []).find((t) => t.language === language && t.step === 1 && t.active)
    const firstSubject = step === 1 ? null : buildDistributionMessage({ step: 1, language, segment: 'operator', guideSlug: 'roma', guides: ['napoli'], offer: 'packages' },
      firstActive ? { subject: firstActive.subject, body: firstActive.body } : null).subject
    try {
      return buildDistributionMessage({ step, language, segment: 'operator', guideSlug: 'roma', guides: ['napoli'], offer: 'packages',
        hook: withHook ? SAMPLE_HOOK[language] : null, threadSubject: firstSubject }, { subject: draft.subject || null, body: draft.body })
    } catch {
      return null
    }
  }, [data, language, step, draft, withHook])

  function insertPlaceholder(name: PlaceholderName) {
    const el = bodyRef.current
    const token = `{{${name}}}`
    if (!el) { setDraft((d) => ({ ...d, body: `${d.body}${token}` })); return }
    const start = el.selectionStart ?? draft.body.length
    const end = el.selectionEnd ?? start
    const body = `${draft.body.slice(0, start)}${token}${draft.body.slice(end)}`
    setDraft((d) => ({ ...d, body }))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length) })
  }

  async function save() {
    setSaving(true)
    try {
      await apiFetch('/api/distribution/templates', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offer: 'packages', language, step, subject: draft.subject, body: draft.body, note }),
      })
      showToast('Nuova versione salvata: le prossime email partono con questo testo')
      await load()
    } catch (saveError) {
      showToast(saveError instanceof Error ? saveError.message : 'Testo non salvato')
    } finally {
      setSaving(false)
    }
  }

  async function activate(payload: Record<string, unknown>, message: string) {
    try {
      await apiFetch('/api/distribution/templates', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      showToast(message)
      await load()
    } catch (patchError) {
      showToast(patchError instanceof Error ? patchError.message : 'Versione non cambiata')
    }
  }

  const statsOf = (templateId: string | null) => data?.stats[versionKey(templateId, language, step)]
  const versionLabel = (templateId: string | null) => {
    if (!templateId) return 'standard'
    const t = data?.templates.find((row) => row.id === templateId)
    return t ? `v${t.version}` : 'versione tolta'
  }

  const totals = useMemo(() => {
    const all = Object.values(data?.stats || {})
    const sum = (k: keyof VersionStats) => all.reduce((n, s) => n + s[k], 0)
    return { contacted: data?.contacted || 0, interested: sum('interested'), no: sum('not_interested') + sum('unsubscribed'), bounced: sum('bounced') }
  }, [data])

  const replies = (data?.replies || []).filter((r) => replyFilter === 'all' || (replyFilter === 'reply' ? r.kind === 'reply' : r.kind === 'not_interested' || r.kind === 'unsubscribe'))

  if (!isAdmin) {
    return (
      <div className="dash-content marketing-page">
        <MarketingNav />
        <div className="dash-card">I testi delle email ai partner sono del titolare.</div>
      </div>
    )
  }

  const standardStats = statsOf(null)

  return (
    <div className="dash-content marketing-page">
      <MarketingNav />

      <div className="marketing-header">
        <div>
          <div className="marketing-kicker">Marketing · Agente Distribuzione</div>
          <h1>Email ai tour operator: pacchetti di guide</h1>
          <p>
            Le tre email che l’agente manda da info@ a tour operator, DMC e agenzie italiane. Ogni salvataggio è una versione nuova:
            le prossime email partono con quella, le vecchie restano con i loro numeri, così si vede quale testo fa rispondere.
            I prezzi all’ingrosso non si scrivono: si dicono al telefono.
          </p>
        </div>
      </div>

      {data?.unavailable && (
        <div className="inline-error">
          Manca la migration <code>20261214110000_distribution_templates.sql</code>: si vedono il testo standard e le risposte, ma le versioni non si salvano.
        </div>
      )}
      {error && <div className="inline-error">{error}</div>}

      <div className="ideas-stats">
        <div><strong>{totals.contacted}</strong><span>Aziende scritte</span></div>
        <div><strong>{totals.interested}</strong><span>Hanno risposto</span></div>
        <div><strong>{totals.no}</strong><span>No / non ricontattare</span></div>
        <div><strong>{totals.bounced}</strong><span>Non recapitate</span></div>
        <div><strong>{totals.contacted ? `${Math.round((totals.interested / totals.contacted) * 100)}%` : '—'}</strong><span>Risposte utili</span></div>
      </div>

      <div className="dash-card">
        <div className="pe-replies-head">
          <div>
            <h2 className="pe-h2">Simulazione: chi riceverebbe le prossime email</h2>
            <p className="pe-hint">Stesse regole e stessi testi dell’agente, ma non parte niente e non si scrive niente. La frase d’apertura su misura la scrive l’agente al momento: qui non c’è.</p>
          </div>
          <button className="btn btn-primary" disabled={simLoading} onClick={simulate}>{simLoading ? 'Calcolo…' : sim ? 'Rifai la simulazione' : 'Simula il prossimo giro'}</button>
        </div>
        {sim && (
          <>
            <div className="pe-sim-status">
              <span>Agente: <strong>{sim.agent.enabled === null ? 'non registrato' : sim.agent.enabled ? 'acceso' : 'spento'}</strong></span>
              <span>Invio: <strong>{sim.send_enabled ? 'acceso' : 'spento'}</strong></span>
              <span>Modo: <strong>{sim.agent.autopilot ? 'automatico' : 'pilota (approvi tu)'}</strong></span>
              <span>Al giorno: <strong>{sim.agent.daily_new}</strong></span>
              <span>Solo Italia: <strong>{sim.agent.foreign ? 'no' : 'sì'}</strong></span>
              <span>Aziende candidate: <strong>{sim.rows}</strong></span>
            </div>
            {sim.emails.length === 0 ? (
              <div className="pe-hint">Nessuna azienda pronta da scrivere con le regole di oggi{sim.skipped.length ? `: ${sim.skipped.length} saltate (sotto il motivo)` : ''}.</div>
            ) : (
              <ul className="pe-replies">
                {sim.emails.map((e, i) => {
                  const open = openSim === e.entity_id
                  return (
                    <li key={e.entity_id} className={open ? 'open' : ''}>
                      <button className="pe-reply-row" onClick={() => setOpenSim(open ? null : e.entity_id)} aria-expanded={open}>
                        <span className="pe-sim-n">{i + 1}</span>
                        <span className={`pe-kind ${e.offer === 'packages' ? 'pe-kind-reply' : ''}`}>{OFFER_LABEL[e.offer] || e.offer}</span>
                        <strong>{e.name}</strong>
                        <span className="pe-meta">{TYPE_LABEL[e.type_code || ''] || e.type_code || '—'} · {e.national ? 'tutta Italia' : [e.guide_slug, ...e.guides].filter(Boolean).join(', ') || '—'} · {e.email}{e.language === 'en' ? ' · EN' : ''}</span>
                      </button>
                      {open && (
                        <div className="pe-reply-body">
                          <div className="pe-hint">Fascia {e.tier} · valore {e.score} · testo {e.template_id ? 'modificato' : 'standard'} · partirebbe {e.sends}{e.website ? <> · <a href={e.website} target="_blank" rel="noreferrer">sito</a></> : null}</div>
                          <div className="pe-subject">{e.subject}</div>
                          <pre className="pe-mail">{e.body}</pre>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            {sim.skipped.length > 0 && (
              <details className="pe-skipped">
                <summary>{sim.skipped.length} aziende saltate e perché</summary>
                <ul>{sim.skipped.slice(0, 100).map((s) => <li key={s}>{s}</li>)}</ul>
              </details>
            )}
          </>
        )}
      </div>

      <div className="dash-card pe-toolbar">
        <div className="pe-tabs" role="tablist" aria-label="Email della sequenza">
          {STEPS.map((s) => (
            <button key={s.step} role="tab" aria-selected={step === s.step} className={step === s.step ? 'active' : ''} onClick={() => setStep(s.step)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="pe-tabs" role="tablist" aria-label="Lingua">
          {(['it', 'en'] as Language[]).map((lang) => (
            <button key={lang} role="tab" aria-selected={language === lang} className={language === lang ? 'active' : ''} onClick={() => setLanguage(lang)}>
              {lang === 'it' ? '🇮🇹 Italiano' : '🇬🇧 Inglese'}
            </button>
          ))}
        </div>
        <span className="pe-when">{STEPS[step - 1].when} · in uso: <strong>{active ? `v${active.version}` : 'testo standard'}</strong></span>
      </div>

      <div className="pe-grid">
        <div className="dash-card pe-editor">
          {step === 1 ? (
            <label className="pe-label">Oggetto
              <input className="ideas-input" value={draft.subject || ''} maxLength={150} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} />
            </label>
          ) : (
            <div className="pe-hint">I promemoria rispondono alla prima email: l’oggetto è «Re: …» quello della prima.</div>
          )}
          <label className="pe-label">Testo
            <textarea ref={bodyRef} className="ideas-input pe-body" rows={18} value={draft.body} onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))} />
          </label>
          <div className="pe-placeholders">
            <span>Inserisci:</span>
            {(Object.keys(PLACEHOLDERS) as PlaceholderName[]).map((name) => (
              <button key={name} type="button" title={PLACEHOLDERS[name]} onClick={() => insertPlaceholder(name)}>{`{{${name}}}`}</button>
            ))}
          </div>
          <label className="pe-label">Cosa cambi e perché (resta accanto alla versione)
            <input className="ideas-input" value={note} maxLength={500} placeholder="es. oggetto più corto, domanda sul numero di clienti in apertura" onChange={(e) => setNote(e.target.value)} />
          </label>
          {errors.length > 0 && <ul className="pe-errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <div className="pe-actions">
            <button className="btn btn-primary" disabled={!dirty || errors.length > 0 || saving || data?.unavailable} onClick={save}>
              {saving ? 'Salvo…' : 'Salva come nuova versione'}
            </button>
            <button className="btn btn-ghost" disabled={!dirty} onClick={() => setDraft({ subject: current.subject || '', body: current.body })}>Annulla le modifiche</button>
            {active && (
              <button className="btn btn-ghost" onClick={() => { if (window.confirm('Tornare al testo standard per questa email? Le versioni salvate restano.')) void activate({ offer: 'packages', language, step, standard: true }, 'Si torna al testo standard') }}>
                Torna al testo standard
              </button>
            )}
          </div>
        </div>

        <div className="dash-card pe-preview">
          <div className="pe-preview-head">
            <strong>Anteprima</strong>
            <label><input type="checkbox" checked={withHook} onChange={(e) => setWithHook(e.target.checked)} /> con la frase d’apertura su di loro</label>
          </div>
          <div className="pe-sample">Esempio: Viaggi Rossi (tour operator), guide di Roma e Napoli</div>
          {preview ? (
            <>
              <div className="pe-subject">{preview.subject || '(oggetto)'}</div>
              <pre className="pe-mail">{preview.body}</pre>
            </>
          ) : <div className="pe-hint">Anteprima non disponibile.</div>}
          <div className="pe-pricelist">
            <strong>Listino (solo al telefono e nel preventivo)</strong>
            <ul>{guidePackagePriceList().map((line) => <li key={line}>{line}</li>)}</ul>
          </div>
        </div>
      </div>

      <div className="dash-card">
        <h2 className="pe-h2">Versioni di questa email</h2>
        <div className="pe-table-wrap">
          <table className="pe-table">
            <thead>
              <tr><th>Versione</th><th>Salvata</th><th>Nota</th><th>Inviate</th><th>Risposte</th><th>Interessati</th><th>No</th><th>Non recap.</th><th>Tasso</th><th /></tr>
            </thead>
            <tbody>
              {[...versions, null].map((t) => {
                const s = statsOf(t?.id || null)
                const rate = replyRate(s)
                const isActive = t ? t.active : !active
                return (
                  <tr key={t?.id || 'standard'} className={isActive ? 'pe-active' : ''}>
                    <td><strong>{t ? `v${t.version}` : 'Standard'}</strong>{isActive && <span className="pe-badge">in uso</span>}</td>
                    <td>{t ? fmtDate(t.created_at) : '—'}</td>
                    <td className="pe-note">{t ? t.note || '' : 'Il testo scritto nel codice'}</td>
                    <td>{s?.sent || 0}</td>
                    <td>{s?.replies || 0}</td>
                    <td>{s?.interested || 0}</td>
                    <td>{(s?.not_interested || 0) + (s?.unsubscribed || 0)}</td>
                    <td>{s?.bounced || 0}</td>
                    <td>{rate === null ? '—' : `${rate}%`}</td>
                    <td>
                      {!isActive && t && <button className="btn btn-ghost btn-sm" onClick={() => activate({ id: t.id }, `Ora parte la v${t.version}`)}>Usa questa</button>}
                      {!isActive && !t && <button className="btn btn-ghost btn-sm" onClick={() => activate({ offer: 'packages', language, step, standard: true }, 'Si torna al testo standard')}>Usa questa</button>}
                      {t && <button className="btn btn-ghost btn-sm" onClick={() => { setDraft({ subject: t.subject || '', body: t.body }); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Copia nell’editor</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="pe-hint">
          Una risposta conta per l’ultima email che il contatto aveva ricevuto. Con pochi invii i numeri oscillano: confronta le versioni dopo almeno 30-40 email ciascuna.
          {standardStats && standardStats.sent === 0 && versions.length === 0 ? ' Nessuna email partita ancora con questa tappa.' : ''}
        </p>
      </div>

      <div className="dash-card">
        <div className="pe-replies-head">
          <h2 className="pe-h2">Cosa rispondono</h2>
          <div className="pe-tabs">
            {([['all', 'Tutte'], ['reply', 'Hanno risposto'], ['no', 'No']] as const).map(([k, label]) => (
              <button key={k} className={replyFilter === k ? 'active' : ''} onClick={() => setReplyFilter(k)}>{label}</button>
            ))}
          </div>
        </div>
        {!data ? <div className="pe-hint">Caricamento…</div> : replies.length === 0 ? (
          <div className="pe-hint">Ancora nessuna risposta alle email dei pacchetti. Arrivano qui appena l’agente le legge in Gmail (ogni 15 minuti).</div>
        ) : (
          <ul className="pe-replies">
            {replies.map((r) => {
              const kind = KIND_LABEL[r.kind] || { label: r.kind, cls: '' }
              const open = openReply === r.outreach_id
              return (
                <li key={r.outreach_id} className={open ? 'open' : ''}>
                  <button className="pe-reply-row" onClick={() => setOpenReply(open ? null : r.outreach_id)} aria-expanded={open}>
                    <span className={`pe-kind ${kind.cls}`}>{kind.label}</span>
                    <strong>{r.name}</strong>
                    <span className="pe-meta">{fmtDate(r.at)} · dopo l’email {r.step} · {versionLabel(r.template_id)}{r.language === 'en' ? ' · EN' : ''}</span>
                  </button>
                  {open && (
                    <div className="pe-reply-body">
                      {r.subject && <div className="pe-subject">{r.subject}</div>}
                      <pre className="pe-mail">{r.text || '(testo non salvato)'}</pre>
                      <div className="pe-actions">
                        {r.contact_id && <Link className="btn btn-ghost btn-sm" href={`/contacts/${r.contact_id}`}>Apri il contatto</Link>}
                        <a className="btn btn-ghost btn-sm" href={`https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`from:${r.email}`)}`} target="_blank" rel="noreferrer">Cerca in Gmail</a>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
