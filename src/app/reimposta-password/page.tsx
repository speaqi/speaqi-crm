'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BrandLockup } from '@/components/layout/BrandLockup'
import { newPasswordProblem, recoveryLinkError } from '@/lib/password-reset'
import { createClient } from '@/lib/supabase'

type Stage = 'checking' | 'ready' | 'invalid' | 'done'

export default function ResetPasswordPage() {
  const router = useRouter()
  const [stage, setStage] = useState<Stage>('checking')
  const [linkError, setLinkError] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const fromUrl = recoveryLinkError(window.location.hash, window.location.search)
    if (fromUrl) {
      setLinkError(fromUrl)
      setStage('invalid')
      return
    }

    // Il client legge da solo il token del link (detectSessionInUrl) e apre la
    // sessione di recupero; qui si aspetta che ci sia.
    const supabase = createClient()
    let settled = false
    const ready = () => {
      settled = true
      setStage((current) => (current === 'checking' ? 'ready' : current))
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || (session?.user && event === 'SIGNED_IN')) ready()
    })
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) ready()
    })
    const timer = window.setTimeout(() => {
      if (!settled) {
        setLinkError('Il link non è valido o è scaduto: chiedine uno nuovo.')
        setStage('invalid')
      }
    }, 4000)

    return () => {
      listener.subscription.unsubscribe()
      window.clearTimeout(timer)
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const problem = newPasswordProblem(password, confirm)
    if (problem) {
      setError(problem)
      return
    }
    setError('')
    setSaving(true)
    const supabase = createClient()
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setSaving(false)
    if (updateError) {
      setError(
        /different from the old/i.test(updateError.message)
          ? 'La nuova password deve essere diversa da quella di prima.'
          : `Password non aggiornata: ${updateError.message}`
      )
      return
    }
    // Il token è nell'URL: lo si toglie prima di andare avanti.
    window.history.replaceState(null, '', window.location.pathname)
    setStage('done')
    window.setTimeout(() => router.replace('/dashboard'), 1500)
  }

  return (
    <div className="login-page">
      <div className="login-box">
        <div className="login-logo">
          <BrandLockup subtitle="Nuova password" tone="light" size="hero" centered />
        </div>

        {stage === 'checking' && <p className="login-note">Controllo il link…</p>}

        {stage === 'invalid' && (
          <div className="login-form">
            <div className="login-error">{linkError}</div>
            <Link href="/password-dimenticata" className="login-link">Chiedi un nuovo link</Link>
          </div>
        )}

        {stage === 'done' && <p className="login-note">Password aggiornata. Ti porto nel CRM…</p>}

        {stage === 'ready' && (
          <form className="login-form" onSubmit={handleSubmit}>
            <input
              className="login-input"
              type="password"
              autoComplete="new-password"
              placeholder="Nuova password (min. 8 caratteri)"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
            <input
              className="login-input"
              type="password"
              autoComplete="new-password"
              placeholder="Ripeti la nuova password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              required
            />
            {error && <div className="login-error">{error}</div>}
            <button type="submit" className="login-btn" disabled={saving}>
              {saving ? 'Salvataggio…' : 'Salva la nuova password'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
