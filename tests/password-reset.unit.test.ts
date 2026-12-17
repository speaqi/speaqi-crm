import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  newPasswordProblem,
  normalizeResetEmail,
  recoveryLinkError,
  resetRedirectUrl,
} from '../src/lib/password-reset'

describe('recupero password', () => {
  test('la password nuova segue le regole dei collaboratori', () => {
    assert.match(newPasswordProblem('corta', 'corta') || '', /almeno 8/)
    assert.match(newPasswordProblem('x'.repeat(73), 'x'.repeat(73)) || '', /massimo 72/)
    assert.match(newPasswordProblem('password1', 'password2') || '', /non coincidono/)
    assert.equal(newPasswordProblem('password1', 'password1'), null)
  })

  test('il link riporta alla pagina di reimpostazione dello stesso CRM', () => {
    assert.equal(resetRedirectUrl('https://crm.speaqi.com'), 'https://crm.speaqi.com/reimposta-password')
    assert.equal(resetRedirectUrl('http://localhost:3000/'), 'http://localhost:3000/reimposta-password')
  })

  test('riconosce un link scaduto o non valido', () => {
    assert.equal(recoveryLinkError('#access_token=abc&type=recovery'), null)
    assert.match(
      recoveryLinkError('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid') || '',
      /scaduto/
    )
    assert.match(recoveryLinkError('', '?error=server_error') || '', /non è valido/)
  })

  test("normalizza l'email", () => {
    assert.equal(normalizeResetEmail('  Io@Example.IT '), 'io@example.it')
    assert.equal(normalizeResetEmail('non-email'), null)
  })
})
