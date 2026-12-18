'use client'

import Link from 'next/link'
import { useState } from 'react'
import { BrandLockup } from '@/components/layout/BrandLockup'
import { normalizeResetEmail, resetRedirectUrl } from '@/lib/password-reset'
import { createClient } from '@/lib/supabase'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const normalized = normalizeResetEmail(email)
    if (!normalized) {
      setError('Scrivi un indirizzo email valido')
      return
    }

    setLoading(true)
    const supabase = createClient()
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalized, {
      redirectTo: resetRedirectUrl(window.location.origin),
    })
    setLoading(false)

    // Troppe richieste è l'unico errore da mostrare. Per il resto la risposta è
    // la stessa che l'email abbia un accesso o no: la pagina non deve dire chi
    // è registrato.
    if (resetError && (resetError.status === 429 || /rate limit/i.test(resetError.message))) {
      setError('Troppe richieste: riprova tra qualche minuto.')
      return
    }
    setSentTo(normalized)
  }

  return (
    <div className="login-page">
      <div className="login-box">
        <div className="login-logo">
          <BrandLockup subtitle="Recupera la password" tone="light" size="hero" centered />
        </div>

        {sentTo ? (
          <div className="login-form">
            <p className="login-note">
              Se <strong>{sentTo}</strong> ha un accesso al CRM, tra poco riceverai un&apos;email
              con il link per scegliere una nuova password. Controlla anche lo spam.
            </p>
            <Link href="/login" className="login-link">Torna all&apos;accesso</Link>
          </div>
        ) : (
          <form className="login-form" onSubmit={handleSubmit}>
            <p className="login-note">Scrivi l&apos;email con cui accedi: ti mandiamo il link per scegliere una nuova password.</p>
            <input
              className="login-input"
              type="email"
              autoComplete="email"
              placeholder="Email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              disabled={loading}
              required
            />
            {error && <div className="login-error">{error}</div>}
            <button type="submit" className="login-btn" disabled={loading}>
              {loading ? 'Invio in corso…' : 'Mandami il link'}
            </button>
            <Link href="/login" className="login-link">Torna all&apos;accesso</Link>
          </form>
        )}
      </div>
    </div>
  )
}
