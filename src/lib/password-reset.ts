// Recupero della password del CRM (Supabase Auth).
//
// Il flusso: /password-dimenticata chiede il link (resetPasswordForEmail), il
// link riporta a /reimposta-password con la sessione di recupero nell'URL, lì
// si sceglie la password nuova (updateUser). Le regole della password sono le
// stesse dei collaboratori (team-login.ts): 8–72 caratteri.

export const RESET_MIN_PASSWORD_LENGTH = 8
export const RESET_MAX_PASSWORD_LENGTH = 72
export const RESET_PASSWORD_PATH = '/reimposta-password'

/** Messaggio d'errore per la password nuova, o null se va bene. */
export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < RESET_MIN_PASSWORD_LENGTH) {
    return `La password deve avere almeno ${RESET_MIN_PASSWORD_LENGTH} caratteri`
  }
  if (password.length > RESET_MAX_PASSWORD_LENGTH) {
    return `Password troppo lunga (massimo ${RESET_MAX_PASSWORD_LENGTH} caratteri)`
  }
  if (password !== confirm) return 'Le due password non coincidono'
  return null
}

/** Indirizzo a cui il link dell'email riporta: sempre la stessa origine del CRM. */
export function resetRedirectUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}${RESET_PASSWORD_PATH}`
}

/**
 * Errore che Supabase scrive nell'URL quando il link non vale più
 * (`#error=access_denied&error_code=otp_expired&error_description=...`).
 */
export function recoveryLinkError(hash: string, search = ''): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const query = new URLSearchParams(search.replace(/^\?/, ''))
  const code = params.get('error_code') || query.get('error_code')
  const error = params.get('error') || query.get('error')
  if (!code && !error) return null
  if (code === 'otp_expired') return 'Il link è scaduto o è già stato usato: chiedine uno nuovo.'
  return 'Il link non è valido: chiedine uno nuovo.'
}

/** Normalizza l'email inserita; null se non sembra un'email. */
export function normalizeResetEmail(value: string): string | null {
  const email = value.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

/**
 * Token del link di recupero, letto dall'URL prima che Supabase lo tolga.
 * Solo un link `type=recovery` vale: una sessione già aperta nel browser non
 * deve bastare ad aprire il modulo, perché Supabase la tiene anche quando il
 * token del link non è valido, e la password cambierebbe sull'account sbagliato.
 */
export function recoveryTokenFromUrl(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  if (params.get('type') !== 'recovery') return null
  return params.get('access_token') || null
}

/** La sessione è quella aperta da questo link di recupero. */
export function isLinkSession(sessionToken: string | null | undefined, linkToken: string | null): boolean {
  return Boolean(linkToken && sessionToken && sessionToken === linkToken)
}
