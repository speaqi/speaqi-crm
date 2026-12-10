'use client'

import { useState } from 'react'
import { WINE_CALL_WINDOWS, WINE_CALL_WINDOW_LABELS, type WineCallWindow } from '@/lib/wine-interest'
import styles from './cantina.module.css'

export function CallbackForm({ token, defaultPhone, defaultName }: { token: string; defaultPhone: string; defaultName: string }) {
  const [phone, setPhone] = useState(defaultPhone)
  const [name, setName] = useState(defaultName)
  const [window, setWindow] = useState<WineCallWindow>('quando_volete')
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')
  const [message, setMessage] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!phone.trim()) {
      setState('error')
      setMessage('Scriva un numero di telefono: è il modo più veloce per sentirci.')
      return
    }
    setState('sending')
    setMessage('')
    try {
      const response = await fetch('/api/wine-project/interest', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, phone, name, window, note }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Richiesta non riuscita.')
      setState('done')
    } catch (error) {
      setState('error')
      setMessage(error instanceof Error ? error.message : 'Richiesta non riuscita.')
    }
  }

  if (state === 'done') {
    return (
      <div className={styles.done} role="status">
        <strong>Grazie, richiesta ricevuta.</strong>
        <p>Vi chiamiamo {WINE_CALL_WINDOW_LABELS[window]} al numero {phone}.</p>
      </div>
    )
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label>
        Nome e cognome
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={160} />
      </label>
      <label>
        Telefono
        <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" autoComplete="tel" inputMode="tel" required maxLength={40} />
      </label>
      <label>
        Quando preferite essere chiamati
        <select value={window} onChange={(e) => setWindow(e.target.value as WineCallWindow)}>
          {WINE_CALL_WINDOWS.map((value) => (
            <option key={value} value={value}>{WINE_CALL_WINDOW_LABELS[value]}</option>
          ))}
        </select>
      </label>
      <label>
        Qualcosa che dobbiamo sapere (facoltativo)
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={600} placeholder="Es. saremo a Vinitaly, padiglione…" />
      </label>
      {state === 'error' && message ? <p className={styles.error} role="alert">{message}</p> : null}
      <button type="submit" disabled={state === 'sending'}>
        {state === 'sending' ? 'Invio…' : 'Richiamatemi'}
      </button>
    </form>
  )
}
