'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useRouter } from 'next/navigation'
import { BrandLockup } from '@/components/layout/BrandLockup'
import { isLinkSession, newPasswordProblem, recoveryLinkError, recoveryTokenFromUrl } from '@/lib/password-reset'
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

  // Account che ha dimostrato il recupero: la password si scrive solo su di lui.
  const recoveryUserRef = useRef<string | null>(null)
  const initialUrlRef = useRef<{ hash: string; search: string } | null>(null)

  useEffect(() => {
    // Si legge l'URL prima di creare il client: Supabase toglie il token dall'URL.
    // Una volta sola per pagina: alla seconda lettura (effetti doppi di React in
    // sviluppo) Supabase ha già tolto il token dall'URL.
    if (!initialUrlRef.current) {
      initialUrlRef.current = { hash: window.location.hash, search: window.location.search }
    }
    const { hash, search } = initialUrlRef.current
    const fromUrl = recoveryLinkError(hash, search)
    const linkToken = recoveryTokenFromUrl(hash)
    if (fromUrl || !linkToken) {
      setLinkError(fromUrl || 'Apri questa pagina dal link che hai ricevuto per email.')
      setStage('invalid')
      return
    }

    // Il client legge da solo il token del link (detectSessionInUrl) e apre la
    // sessione di recupero. Vale solo la sessione di QUESTO link: se il token non
    // è valido Supabase tiene la sessione già aperta nel browser, che non deve
    // bastare ad aprire il modulo.
    const supabase = createClient()
    let settled = false
    const accept = (session: Session | null) => {
      if (!session?.user || !isLinkSession(session.access_token, linkToken)) return
      settled = true
      recoveryUserRef.current = session.user.id
      // Anche dopo lo scadere dell'attesa: un recupero arrivato tardi riapre il modulo.
      setLinkError('')
      setStage((current) => (current === 'done' ? current : 'ready'))
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        recoveryUserRef.current = null
        setStage((current) => (current === 'ready' ? 'invalid' : current))
        setLinkError('La sessione di recupero è stata chiusa: chiedi un nuovo link.')
        return
      }
      accept(session)
    })
    supabase.auth.getSession().then(({ data: { session } }) => accept(session))
    const timer = window.setTimeout(() => {
      if (!settled) {
        setLinkError('Il link non è valido o è scaduto: chiedine uno nuovo.')
        setStage((current) => (current === 'checking' ? 'invalid' : current))
      }
    }, 8000)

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
    // Se nel frattempo nel browser è entrato un altro account, non si tocca la sua password.
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.user || session.user.id !== recoveryUserRef.current) {
      setSaving(false)
      recoveryUserRef.current = null
      setLinkError('La sessione è cambiata da quando hai aperto il link: chiedine uno nuovo.')
      setStage('invalid')
      return
    }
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
