import crypto from 'crypto'
import { createActivities, syncPendingCallTask, updateContactSummary } from '@/lib/server/crm'
import { applyReplyOutcome, logAiDecision, logLeadActivity } from '@/lib/server/ai-ready'
import { nextFollowupAfterEmail, nextHoldingFollowup } from '@/lib/sla'
import { isClosedStatus } from '@/lib/data'
import { recordWhatsappEvent } from '@/lib/server/whatsapp-notify'
import type { CRMContact, GmailAccountStatus, GmailMessage } from '@/types'

type GmailAccountRecord = {
  id: string
  user_id: string
  email: string
  refresh_token: string
  scope?: string | null
  token_type?: string | null
  history_id?: string | null
  last_sync_at?: string | null
}

type GoogleTokenResponse = {
  access_token: string
  expires_in?: number
  refresh_token?: string
  scope?: string
  token_type?: string
}

type GmailMessageRef = {
  id: string
  threadId?: string
}

type GmailHeader = {
  name?: string
  value?: string
}

type GmailPayload = {
  mimeType?: string
  body?: {
    data?: string
  }
  headers?: GmailHeader[]
  parts?: GmailPayload[]
}

type GmailApiMessage = {
  id: string
  labelIds?: string[]
  threadId?: string
  snippet?: string
  internalDate?: string
  payload?: GmailPayload
}

type GmailSendAs = {
  sendAsEmail?: string
  displayName?: string
  isDefault?: boolean
  signature?: string
  verificationStatus?: string
}

export type EmailSignature = {
  html: string
  text: string
  source: 'gmail' | 'settings'
}

export class GmailReconnectRequiredError extends Error {
  code = 'gmail_reconnect_required'

  constructor() {
    super('Autorizzazione Gmail scaduta o revocata. Apri la pagina Gmail e premi "Ricollega Gmail", poi riprova.')
    this.name = 'GmailReconnectRequiredError'
  }
}

export function isGmailReconnectRequired(error: unknown) {
  return (
    error instanceof GmailReconnectRequiredError ||
    (error instanceof Error && error.message.toLowerCase().includes('invalid_grant'))
  )
}

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GMAIL_API_BASE_URL = 'https://gmail.googleapis.com/gmail/v1'
const GMAIL_SIGNATURE_SCOPE = 'https://www.googleapis.com/auth/gmail.settings.basic'
const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  GMAIL_SIGNATURE_SCOPE,
  'https://www.googleapis.com/auth/calendar.events',
]

export const GMAIL_CONFIG_KEYS = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
  'GMAIL_TOKEN_ENCRYPTION_KEY',
] as const

type GmailConfigKey = (typeof GMAIL_CONFIG_KEYS)[number]

export function getGmailConfigStatus() {
  const values: Record<GmailConfigKey, string | undefined> = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI: process.env.GOOGLE_REDIRECT_URI,
    GMAIL_TOKEN_ENCRYPTION_KEY: process.env.GMAIL_TOKEN_ENCRYPTION_KEY,
  }

  const present = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, !!value])
  ) as Record<GmailConfigKey, boolean>

  const missing = GMAIL_CONFIG_KEYS.filter((key) => !present[key])

  return {
    configured: missing.length === 0,
    present,
    missing,
  }
}

export function formatMissingGmailConfigMessage(missing: readonly string[]) {
  if (!missing.length) return null
  return `Config Gmail incompleta nel runtime del deploy: mancano ${missing.join(', ')}.`
}

function getGoogleConfig() {
  const { present } = getGmailConfigStatus()
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  const redirectUri = process.env.GOOGLE_REDIRECT_URI
  const encryptionKey = process.env.GMAIL_TOKEN_ENCRYPTION_KEY

  if (!present.GOOGLE_CLIENT_ID) throw new Error('GOOGLE_CLIENT_ID is required')
  if (!present.GOOGLE_CLIENT_SECRET) throw new Error('GOOGLE_CLIENT_SECRET is required')
  if (!present.GOOGLE_REDIRECT_URI) throw new Error('GOOGLE_REDIRECT_URI is required')
  if (!present.GMAIL_TOKEN_ENCRYPTION_KEY) throw new Error('GMAIL_TOKEN_ENCRYPTION_KEY is required')

  return {
    clientId: clientId!,
    clientSecret: clientSecret!,
    redirectUri: redirectUri!,
    encryptionKey: encryptionKey!,
  }
}

function getSymmetricKey() {
  return crypto.createHash('sha256').update(getGoogleConfig().encryptionKey).digest()
}

export function encryptSecret(value: string) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', getSymmetricKey(), iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()

  return [iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.')
}

function decryptSecret(value: string) {
  const [ivBase64, tagBase64, payloadBase64] = String(value || '').split('.')
  if (!ivBase64 || !tagBase64 || !payloadBase64) {
    throw new Error('Invalid encrypted token format')
  }

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getSymmetricKey(),
    Buffer.from(ivBase64, 'base64url')
  )
  decipher.setAuthTag(Buffer.from(tagBase64, 'base64url'))

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payloadBase64, 'base64url')),
    decipher.final(),
  ])

  return decrypted.toString('utf8')
}

export function isMissingRelation(error: unknown) {
  return !!error && typeof error === 'object' && 'code' in error && String((error as { code?: unknown }).code) === '42P01'
}

function normalizeEmail(value?: string | null) {
  return String(value || '').trim().toLowerCase()
}

function uniqueEmails(values: Array<string | null | undefined>) {
  return Array.from(
    new Set(
      values
        .flatMap((value) => extractEmailAddresses(value))
        .map((item) => item.toLowerCase())
        .filter(Boolean)
    )
  )
}

function extractEmailAddresses(value?: string | null) {
  if (!value) return []
  const matches = String(value).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)
  return matches ? Array.from(new Set(matches.map((item) => item.toLowerCase()))) : []
}

function decodeBase64Url(value?: string) {
  if (!value) return ''
  return Buffer.from(value, 'base64url').toString('utf8')
}

function stripHtml(html: string) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeScopeList(scope?: string | null) {
  return String(scope || '')
    .split(/\s+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function gmailAccountHasSignatureScope(account: { scope?: string | null } | null | undefined) {
  return normalizeScopeList(account?.scope).includes(GMAIL_SIGNATURE_SCOPE)
}

function collectBodies(payload?: GmailPayload | null, bucket = { plain: [] as string[], html: [] as string[] }) {
  if (!payload) return bucket

  const body = decodeBase64Url(payload.body?.data)
  if (payload.mimeType === 'text/plain' && body) bucket.plain.push(body)
  if (payload.mimeType === 'text/html' && body) bucket.html.push(body)

  for (const part of payload.parts || []) {
    collectBodies(part, bucket)
  }

  return bucket
}

function getHeader(headers: GmailHeader[] | undefined, name: string) {
  return headers?.find((header) => String(header.name || '').toLowerCase() === name.toLowerCase())?.value || ''
}

function getMessageTimestamp(message: GmailApiMessage, headers: GmailHeader[] | undefined) {
  const internalDate = Number(message.internalDate || 0)
  if (Number.isFinite(internalDate) && internalDate > 0) {
    return new Date(internalDate).toISOString()
  }

  const parsedDate = Date.parse(getHeader(headers, 'date'))
  if (Number.isFinite(parsedDate)) {
    return new Date(parsedDate).toISOString()
  }

  return new Date().toISOString()
}

function encodeMimeHeader(value: string) {
  return /[^\x20-\x7E]/.test(value)
    ? `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`
    : value
}

function encodeMessageBody(subject: string, to: string, html: string, text: string, messageIdHeader?: string,
  extra: { from?: string; inReplyTo?: string } = {}) {
  const boundary = `crm-${crypto.randomUUID()}`
  const raw = [
    ...(extra.from ? [`From: ${extra.from}`] : []),
    `To: ${to}`,
    `Subject: ${encodeMimeHeader(subject)}`,
    ...(messageIdHeader ? [`Message-ID: ${messageIdHeader}`] : []),
    ...(extra.inReplyTo ? [`In-Reply-To: ${extra.inReplyTo}`, `References: ${extra.inReplyTo}`] : []),
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    html,
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n')

  return Buffer.from(raw, 'utf8').toString('base64url')
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function simpleTextToHtml(value: string) {
  const escaped = escapeHtml(String(value || '').trim())
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.55;color:#111827">${escaped.replace(/\n/g, '<br />')}</div>`
}

export function signatureFromPlainText(value?: string | null): EmailSignature | null {
  const text = String(value || '').trim()
  if (!text) return null

  return {
    source: 'settings',
    text,
    html: simpleTextToHtml(text),
  }
}

function signatureAlreadyIncluded(messageText: string, signatureText: string) {
  const normalizedMessage = String(messageText || '').replace(/\s+/g, ' ').trim().toLowerCase()
  const normalizedSignature = String(signatureText || '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!normalizedMessage || !normalizedSignature) return false
  return normalizedMessage.includes(normalizedSignature.slice(0, Math.min(80, normalizedSignature.length)))
}

export function appendEmailSignature(
  input: { html: string; text: string },
  signature: EmailSignature | null
) {
  if (!signature?.text && !signature?.html) return input
  if (signature.text && signatureAlreadyIncluded(input.text, signature.text)) return input

  const text = [String(input.text || '').trim(), signature.text].filter(Boolean).join('\n\n')
  const html = [
    String(input.html || '').trim() || simpleTextToHtml(input.text || ''),
    '<br />',
    signature.html || simpleTextToHtml(signature.text || ''),
  ]
    .filter(Boolean)
    .join('\n')

  return { html, text }
}

/** Risposta d'errore di Google: lo stato dice se la richiesta e' stata rifiutata (4xx). */
export class GmailRequestError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/**
 * sendContactEmail fallita quando il messaggio e' partito ("sent", con l'id
 * Gmail: manca solo la registrazione nel CRM) o potrebbe esserlo ("unknown":
 * rete o 5xx sulla richiesta di invio). In entrambi i casi non va reinviato.
 */
export class GmailSendOutcomeError extends Error {
  outcome: 'sent' | 'unknown'
  gmailMessageId: string | null
  constructor(message: string, outcome: 'sent' | 'unknown', gmailMessageId: string | null) {
    super(message)
    this.outcome = outcome
    this.gmailMessageId = gmailMessageId
  }
}

async function parseResponse<T>(response: Response, fallback: string) {
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new GmailRequestError(payload?.error?.message || payload?.error || fallback, response.status)
  }
  return payload as T
}

async function gmailApiRequest<T>(accessToken: string, path: string, init: RequestInit = {}) {
  const response = await fetch(`${GMAIL_API_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    cache: 'no-store',
  })

  return parseResponse<T>(response, 'Gmail API request failed')
}

async function listGmailSendAs(accessToken: string) {
  return gmailApiRequest<{ sendAs?: GmailSendAs[] }>(
    accessToken,
    '/users/me/settings/sendAs'
  )
}

async function loadGmailSignatureForAccount(account: GmailAccountRecord | null): Promise<EmailSignature | null> {
  if (!account || !gmailAccountHasSignatureScope(account)) return null

  try {
    const accessToken = await refreshAccessToken(account)
    const payload = await listGmailSendAs(accessToken)
    const accountEmail = normalizeEmail(account.email)
    const candidates = payload.sendAs || []
    const selected =
      candidates.find((item) => item.isDefault && normalizeEmail(item.sendAsEmail) === accountEmail) ||
      candidates.find((item) => normalizeEmail(item.sendAsEmail) === accountEmail) ||
      candidates.find((item) => item.isDefault) ||
      candidates[0]

    const html = String(selected?.signature || '').trim()
    if (!html) return null

    return {
      source: 'gmail',
      html,
      text: stripHtml(html),
    }
  } catch {
    return null
  }
}

export async function loadGmailSignature(supabase: any, userId: string): Promise<EmailSignature | null> {
  const account = await getGmailAccount(supabase, userId)
  return loadGmailSignatureForAccount(account)
}

export async function loadRequiredGmailSignature(supabase: any, userId: string): Promise<EmailSignature> {
  const account = await getGmailAccount(supabase, userId)
  if (!account) {
    throw new Error('Gmail non collegato: collega Gmail prima di creare bozze email.')
  }
  if (!gmailAccountHasSignatureScope(account)) {
    throw new Error('Firma Gmail non autorizzata: ricollega Gmail dalla pagina Gmail per consentire la lettura della firma.')
  }

  const signature = await loadGmailSignatureForAccount(account)
  if (!signature?.html && !signature?.text) {
    throw new Error('Firma Gmail non trovata: configura una firma in Gmail e poi rigenera la bozza.')
  }

  return signature
}

export function buildGmailConnectUrl(state: string) {
  const { clientId, redirectUri } = getGoogleConfig()
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    // select_account forza sempre la scelta dell'account: senza, se il browser
    // ha gia' una sessione Google attiva Google procede con quella senza dare
    // la possibilita' di sceglierne un'altra, ed e' facile collegare per
    // sbaglio l'account personale invece di quello aziendale.
    prompt: 'select_account consent',
    include_granted_scopes: 'true',
    scope: GMAIL_SCOPES.join(' '),
    state,
  })

  return `${GOOGLE_AUTH_URL}?${params.toString()}`
}

export async function exchangeCodeForTokens(code: string) {
  const { clientId, clientSecret, redirectUri } = getGoogleConfig()
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code,
      grant_type: 'authorization_code',
    }),
    cache: 'no-store',
  })

  return parseResponse<GoogleTokenResponse>(response, 'Failed to exchange Google authorization code')
}

export async function refreshAccessToken(account: GmailAccountRecord) {
  const { clientId, clientSecret } = getGoogleConfig()
  const refreshToken = decryptSecret(account.refresh_token)

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    cache: 'no-store',
  })

  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    if (payload?.error === 'invalid_grant') {
      throw new GmailReconnectRequiredError()
    }
    throw new Error(payload?.error_description || payload?.error || 'Failed to refresh Gmail access token')
  }

  const payload = (await response.json()) as GoogleTokenResponse
  return payload.access_token
}

export async function fetchGmailProfile(accessToken: string) {
  return gmailApiRequest<{ emailAddress: string; historyId?: string }>(
    accessToken,
    '/users/me/profile'
  )
}

export async function getGmailAccount(
  supabase: any,
  userId: string,
  options: { tolerateMissingRelation?: boolean } = {}
) {
  try {
    const { data, error } = await supabase
      .from('gmail_accounts')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle()

    if (error) throw error
    return (data || null) as GmailAccountRecord | null
  } catch (error) {
    if (options.tolerateMissingRelation && isMissingRelation(error)) return null
    throw error
  }
}

export function gmailStatus(
  account: GmailAccountRecord | null,
  options: { needsReconnect?: boolean } = {}
): GmailAccountStatus {
  if (!account) return { connected: false }

  return {
    connected: true,
    email: account.email,
    last_sync_at: account.last_sync_at || null,
    signature_readable: gmailAccountHasSignatureScope(account),
    needs_reconnect_for_signature: !gmailAccountHasSignatureScope(account),
    needs_reconnect: options.needsReconnect || false,
  }
}

async function listMessages(accessToken: string, query: string, maxResults = 20) {
  const params = new URLSearchParams({
    q: query,
    maxResults: String(maxResults),
    includeSpamTrash: 'true',
  })

  return gmailApiRequest<{ messages?: GmailMessageRef[] }>(
    accessToken,
    `/users/me/messages?${params.toString()}`
  )
}

async function getMessage(accessToken: string, messageId: string) {
  return gmailApiRequest<GmailApiMessage>(
    accessToken,
    `/users/me/messages/${messageId}?format=full`
  )
}

function normalizeMessageRecord(
  account: GmailAccountRecord,
  message: GmailApiMessage,
  userId: string,
  contactId: string
) {
  const headers = message.payload?.headers || []
  const bodies = collectBodies(message.payload)
  const plain = bodies.plain.join('\n\n').trim()
  const html = bodies.html.join('\n\n').trim()
  const fromEmail = uniqueEmails([getHeader(headers, 'from')])[0] || null
  const toEmails = uniqueEmails([getHeader(headers, 'to')])
  const ccEmails = uniqueEmails([getHeader(headers, 'cc')])
  const accountEmail = normalizeEmail(account.email)
  // Un messaggio inviato da un alias («Invia come», es. info@) ha un altro mittente ma
  // l'etichetta SENT: senza questo controllo diventava una risposta ricevuta.
  const direction = normalizeEmail(fromEmail) === accountEmail || (message.labelIds || []).includes('SENT') ? 'outbound' : 'inbound'
  const subject = getHeader(headers, 'subject') || null

  return {
    user_id: userId,
    gmail_account_id: account.id,
    contact_id: contactId,
    gmail_message_id: message.id,
    gmail_thread_id: message.threadId || null,
    direction,
    subject,
    from_email: fromEmail,
    to_emails: toEmails,
    cc_emails: ccEmails,
    snippet: message.snippet || plain.slice(0, 220) || stripHtml(html).slice(0, 220) || null,
    body_text: plain || stripHtml(html) || null,
    body_html: html || null,
    sent_at: getMessageTimestamp(message, headers),
    synced_at: new Date().toISOString(),
  } satisfies Omit<GmailMessage, 'id' | 'created_at'>
}

async function updateAccountSyncMarker(supabase: any, accountId: string, historyId?: string) {
  await supabase
    .from('gmail_accounts')
    .update({
      history_id: historyId || null,
      last_sync_at: new Date().toISOString(),
    })
    .eq('id', accountId)
}

async function fetchKnownMessageIds(
  supabase: any,
  userId: string,
  contactId: string,
  messageIds: string[]
) {
  if (!messageIds.length) return new Set<string>()

  const { data, error } = await supabase
    .from('gmail_messages')
    .select('gmail_message_id')
    .eq('user_id', userId)
    .eq('contact_id', contactId)
    .in('gmail_message_id', messageIds)

  if (error) throw error
  return new Set((data || []).map((row: any) => String(row.gmail_message_id || '')).filter(Boolean))
}

async function handleInboundReplies(
  supabase: any,
  userId: string,
  contact: CRMContact,
  messages: Array<Omit<GmailMessage, 'id' | 'created_at'>>
) {
  const inboundMessages = messages
    .filter((message) => message.direction === 'inbound')
    .sort((left, right) => new Date(left.sent_at || 0).getTime() - new Date(right.sent_at || 0).getTime())
  if (!inboundMessages.length) return

  for (const message of inboundMessages) {
    const replyText = String(message.body_text || message.snippet || message.subject || 'Risposta email ricevuta').trim()
    if (!replyText) continue

    await logLeadActivity(supabase, userId, {
      leadId: contact.id,
      type: 'email_reply',
      content: replyText,
      metadata: {
        gmail_message_id: message.gmail_message_id,
        gmail_thread_id: message.gmail_thread_id,
        direction: message.direction,
        subject: message.subject,
        source: 'gmail_sync',
      },
    })
  }

  const latestMessage = inboundMessages[inboundMessages.length - 1]
  const latestReplyText = String(
    latestMessage.body_text || latestMessage.snippet || latestMessage.subject || 'Risposta email ricevuta'
  ).trim()
  if (!latestReplyText) return

  // Il primo sync di un contatto importa tutto lo storico: notifichiamo solo le
  // risposte davvero recenti, altrimenti arriverebbero su WhatsApp email di
  // mesi fa come se fossero appena arrivate.
  const replyAge = Date.now() - new Date(latestMessage.sent_at || 0).getTime()
  if (Number.isFinite(replyAge) && replyAge <= OUTBOUND_SYNC_ACTIVITY_WINDOW_HOURS * 60 * 60 * 1000) {
    await recordWhatsappEvent(supabase, {
      userId,
      type: 'email_reply',
      contact,
      detail: latestReplyText,
      source: 'gmail_sync',
      occurredAt: latestMessage.sent_at || undefined,
    })
  }

  const outcome = await applyReplyOutcome(supabase, userId, contact.id, latestReplyText)
  const promoted = (contact.contact_scope || 'crm') === 'holding'

  if (promoted) {
    const promotedAt = new Date().toISOString()
    const { error: promotionError } = await supabase
      .from('contacts')
      .update({
        contact_scope: 'crm',
        promoted_at: promotedAt,
        updated_at: promotedAt,
      })
      .eq('user_id', userId)
      .eq('id', contact.id)

    if (promotionError) throw promotionError

    await createActivities(supabase, [
      {
        user_id: userId,
        contact_id: contact.id,
        type: 'system',
        content: 'Lead promosso automaticamente dalla lista separata dopo reply email.',
        metadata: {
          source: 'gmail_sync',
          gmail_message_id: latestMessage.gmail_message_id,
        },
      },
    ])
  }

  await logAiDecision(
    supabase,
    userId,
    'gmail_reply_sync',
    {
      gmail_message_id: latestMessage.gmail_message_id,
      subject: latestMessage.subject,
      promoted,
      inbound_messages_logged: inboundMessages.length,
    },
    {
      classification: outcome.classification,
      next_action: outcome.next_action,
      score: outcome.score,
    },
    contact.id
  )
}

/**
 * Un'email inviata a mano da Gmail entra nel CRM solo al sync, che puo avvenire
 * molto dopo. Oltre questa finestra la registriamo come messaggio ma non come
 * attivita: il primo sync di un contatto importa tutto lo storico e non deve
 * riversare mesi di email nel log giornaliero e nelle statistiche per agente.
 */
const OUTBOUND_SYNC_ACTIVITY_WINDOW_HOURS = 72

/**
 * Id dei messaggi gia registrati come attivita `email_sent`.
 * In caso di errore assume che siano tutti gia registrati: meglio perdere
 * un'attivita che duplicarla nelle statistiche.
 */
async function loggedOutboundMessageIds(supabase: any, userId: string, contactId: string) {
  const { data, error } = await supabase
    .from('activities')
    .select('metadata')
    .eq('user_id', userId)
    .eq('contact_id', contactId)
    .eq('type', 'email_sent')
    .order('created_at', { ascending: false })
    .limit(200)

  if (error) return null

  const ids = new Set<string>()
  for (const row of data || []) {
    const id = (row?.metadata as { gmail_message_id?: unknown } | null)?.gmail_message_id
    if (typeof id === 'string' && id) ids.add(id)
  }
  return ids
}

/**
 * Allinea al CRM le email inviate fuori dal CRM (bozza aperta e spedita da Gmail):
 * attivita nel log + follow-up, come se fossero partite dal CRM.
 */
async function handleOutboundSyncedMessages(
  supabase: any,
  userId: string,
  contact: CRMContact,
  newMessages: Array<Omit<GmailMessage, 'id' | 'created_at'>>,
  allMessages: Array<Omit<GmailMessage, 'id' | 'created_at'>>
) {
  const cutoff = Date.now() - OUTBOUND_SYNC_ACTIVITY_WINDOW_HOURS * 60 * 60 * 1000
  const recentOutbound = newMessages
    .filter((message) => message.direction === 'outbound' && message.sent_at)
    .filter((message) => new Date(message.sent_at || 0).getTime() >= cutoff)
    .sort((left, right) => new Date(left.sent_at || 0).getTime() - new Date(right.sent_at || 0).getTime())

  if (!recentOutbound.length) return

  // Gli invii partiti dal CRM sono gia loggati da sendContactEmail.
  const alreadyLogged = await loggedOutboundMessageIds(supabase, userId, contact.id)
  if (!alreadyLogged) return

  const pending = recentOutbound.filter((message) => !alreadyLogged.has(message.gmail_message_id))
  if (!pending.length) return

  await createActivities(
    supabase,
    pending.map((message) => ({
      user_id: userId,
      contact_id: contact.id,
      type: 'email_sent',
      content: `Email inviata: ${message.subject || 'senza oggetto'}`,
      // Datata al momento dell'invio, non del sync: il log giornaliero e le
      // analytics per agente devono cadere nel giorno giusto.
      created_at: message.sent_at || undefined,
      metadata: {
        source: 'gmail_sync',
        gmail_message_id: message.gmail_message_id,
        gmail_thread_id: message.gmail_thread_id,
        direction: 'outbound',
        subject: message.subject,
        to: contact.email,
      },
    }))
  )

  for (const message of pending) {
    await recordWhatsappEvent(supabase, {
      userId,
      type: 'email_sent',
      contact,
      detail: message.subject || 'senza oggetto',
      source: 'gmail_sync',
      occurredAt: message.sent_at || undefined,
    })
  }

  const latest = pending[pending.length - 1]
  const latestSentAt = new Date(latest.sent_at || 0).getTime()

  // Se il contatto ha gia risposto dopo quell'invio, il prossimo passo lo decide
  // applyReplyOutcome: non sovrascriverlo con un follow-up di attesa.
  const answered = allMessages.some(
    (message) =>
      message.direction === 'inbound' && new Date(message.sent_at || 0).getTime() > latestSentAt
  )
  if (answered) return
  if (isClosedStatus(String(contact.status || ''))) return

  const sentAt = new Date(latestSentAt)
  const followupAt = (
    (contact.contact_scope || 'crm') === 'holding'
      ? nextHoldingFollowup(sentAt)
      : nextFollowupAfterEmail(contact.status, sentAt)
  ).toISOString()

  const subject = latest.subject || 'senza oggetto'
  await updateContactSummary(supabase, contact.id, `Email inviata: ${subject}`, {
    nextFollowupAt: followupAt,
  })
  await syncPendingCallTask(supabase, userId, contact.id, followupAt, {
    type: 'follow-up',
    priority: Number(contact.priority || 0) >= 3 ? 'high' : Number(contact.priority || 0) >= 2 ? 'medium' : 'low',
    note: `Follow-up dopo email: ${subject}`,
    overwriteNote: true,
  })
}

async function refreshContactEmailSummary(supabase: any, contact: CRMContact, emails: Array<{ direction: string; subject?: string | null; sent_at?: string | null }>) {
  const latest = [...emails]
    .filter((item) => item.sent_at)
    .sort((left, right) => new Date(right.sent_at || 0).getTime() - new Date(left.sent_at || 0).getTime())[0]

  if (!latest?.sent_at) return

  const currentLastContact = contact.last_contact_at ? new Date(contact.last_contact_at).getTime() : 0
  const latestTimestamp = new Date(latest.sent_at).getTime()
  if (!Number.isFinite(latestTimestamp) || latestTimestamp <= currentLastContact) return

  const summaryPrefix = latest.direction === 'outbound' ? 'Email inviata' : 'Email ricevuta'
  const summary = `${summaryPrefix}: ${latest.subject || 'senza oggetto'}`

  const { error } = await supabase
    .from('contacts')
    .update({
      last_contact_at: latest.sent_at,
      last_activity_summary: summary,
      updated_at: new Date().toISOString(),
    })
    .eq('id', contact.id)
    .eq('user_id', contact.user_id)

  if (error) throw error
}

export async function syncContactGmailMessages(
  supabase: any,
  userId: string,
  contact: CRMContact,
  maxResults = 20
) {
  if (!contact.email) {
    return {
      account: null,
      messages: [] as GmailMessage[],
      synced: 0,
    }
  }

  const account = await getGmailAccount(supabase, userId)
  if (!account) {
    return {
      account: null,
      messages: [] as GmailMessage[],
      synced: 0,
    }
  }

  const accessToken = await refreshAccessToken(account)
  const gmailEmailQuery = `(from:"${contact.email}" OR to:"${contact.email}" OR cc:"${contact.email}" OR bcc:"${contact.email}") in:anywhere`
  const list = await listMessages(accessToken, gmailEmailQuery, maxResults)
  const fetchedMessages: GmailApiMessage[] = []

  for (const item of list.messages || []) {
    fetchedMessages.push(await getMessage(accessToken, item.id))
  }

  const normalized = fetchedMessages.map((message) =>
    normalizeMessageRecord(account, message, userId, contact.id)
  )

  let stored: GmailMessage[] = []
  if (normalized.length) {
    const knownMessageIds = await fetchKnownMessageIds(
      supabase,
      userId,
      contact.id,
      normalized.map((message) => message.gmail_message_id)
    )

    const { data, error } = await supabase
      .from('gmail_messages')
      .upsert(normalized, {
        onConflict: 'gmail_account_id,gmail_message_id',
      })
      .select('*')

    if (error) throw error
    stored = (data || []) as GmailMessage[]

    const newMessages = normalized.filter((message) => !knownMessageIds.has(message.gmail_message_id))

    await handleOutboundSyncedMessages(supabase, userId, contact, newMessages, normalized)
    await handleInboundReplies(supabase, userId, contact, newMessages)
  }

  const profile = await fetchGmailProfile(accessToken).catch(() => null)
  await updateAccountSyncMarker(supabase, account.id, profile?.historyId)
  await refreshContactEmailSummary(supabase, contact, normalized)

  return {
    account,
    messages: stored,
    synced: normalized.length,
  }
}

export async function sendContactEmail(
  supabase: any,
  userId: string,
  contact: CRMContact,
  input: {
    subject: string
    html: string
    text: string
    followupAt?: string | null
    appendSignature?: boolean
    messageIdHeader?: string
  }
) {
  if (!contact.email) {
    throw new Error('Il contatto non ha un indirizzo email')
  }

  const account = await getGmailAccount(supabase, userId)
  if (!account) {
    throw new Error('Gmail non collegato')
  }

  const accessToken = await refreshAccessToken(account)
  const signature = input.appendSignature === false ? null : await loadGmailSignatureForAccount(account)
  const signedInput = appendEmailSignature(
    { html: input.html, text: input.text },
    signature
  )
  const raw = encodeMessageBody(input.subject, contact.email, signedInput.html, signedInput.text, input.messageIdHeader)
  // Un contatto in holding non deve intasare la coda giornaliera, ma nemmeno
  // sparire dal radar: prima l'invio azzerava next_followup_at e il contatto
  // non veniva piu ripescato dall'orchestrator. Ora prende una cadenza lenta.
  const isHolding = (contact.contact_scope || 'crm') === 'holding'
  const effectiveFollowupAt = input.followupAt
    ? isHolding
      ? nextHoldingFollowup().toISOString()
      : input.followupAt
    : null

  let sendResult: { id: string; threadId?: string }
  try {
    sendResult = await gmailApiRequest<{ id: string; threadId?: string }>(
      accessToken,
      '/users/me/messages/send',
      {
        method: 'POST',
        body: JSON.stringify({ raw }),
      }
    )
  } catch (error) {
    // Un 4xx e' un rifiuto: il messaggio non e' partito. Rete o 5xx no.
    if (error instanceof GmailRequestError && error.status >= 400 && error.status < 500) throw error
    throw new GmailSendOutcomeError(error instanceof Error ? error.message : 'Esito invio Gmail incerto', 'unknown', null)
  }

  try {
    return await recordSentEmail(supabase, userId, contact, account, accessToken, sendResult, input.subject, effectiveFollowupAt)
  } catch (error) {
    throw new GmailSendOutcomeError(
      error instanceof Error ? error.message : 'Email inviata, registrazione nel CRM non riuscita',
      'sent',
      sendResult.id
    )
  }
}

async function recordSentEmail(
  supabase: any,
  userId: string,
  contact: CRMContact,
  account: GmailAccountRecord,
  accessToken: string,
  sendResult: { id: string; threadId?: string },
  subject: string,
  effectiveFollowupAt: string | null
) {
  const fullMessage = await getMessage(accessToken, sendResult.id)
  const normalized = normalizeMessageRecord(account, fullMessage, userId, contact.id)

  const { data: storedMessage, error: messageError } = await supabase
    .from('gmail_messages')
    .upsert(normalized, {
      onConflict: 'gmail_account_id,gmail_message_id',
    })
    .select('*')
    .single()

  if (messageError) throw messageError

  await createActivities(supabase, [
    {
      user_id: userId,
      contact_id: contact.id,
      type: 'email_sent',
      content: `Email inviata: ${subject}`,
      metadata: {
        source: 'gmail_send',
        gmail_message_id: normalized.gmail_message_id,
        gmail_thread_id: normalized.gmail_thread_id,
        subject: subject,
        to: contact.email,
      },
    },
  ])

  await updateContactSummary(supabase, contact.id, `Email inviata: ${subject}`, {
    nextFollowupAt: effectiveFollowupAt,
    touchLastContactAt: true,
  })

  if (effectiveFollowupAt) {
    await syncPendingCallTask(supabase, userId, contact.id, effectiveFollowupAt, {
      type: 'follow-up',
      priority: Number(contact.priority || 0) >= 3 ? 'high' : Number(contact.priority || 0) >= 2 ? 'medium' : 'low',
      note: `Follow-up dopo email: ${subject}`,
      overwriteNote: true,
    })
  }

  const { error: logError } = await supabase
    .from('email_logs')
    .insert({
      user_id: userId,
      to: contact.email,
      subject: subject,
      type: 'gmail',
      status: 'sent',
    })

  if (logError) {
    // Do not fail the send flow if the secondary log insert is unavailable.
  }

  await recordWhatsappEvent(supabase, {
    userId,
    type: 'email_sent',
    contact,
    detail: subject,
    source: 'gmail_send',
  })

  const profile = await fetchGmailProfile(accessToken).catch(() => null)
  await updateAccountSyncMarker(supabase, account.id, profile?.historyId)

  return {
    account,
    message: storedMessage as GmailMessage,
  }
}

/**
 * Invia un'email dall'account Gmail collegato senza passare da un contatto del CRM
 * (mailing fiere: l'espositore diventa contatto solo se risponde). Niente firma
 * Gmail aggiunta: il testo porta gia' il suo footer.
 */
export async function sendPlainEmail(
  supabase: any,
  userId: string,
  input: { to: string; subject: string; text: string; html?: string }
) {
  const account = await getGmailAccount(supabase, userId)
  if (!account) throw new Error('Gmail non collegato')
  const accessToken = await refreshAccessToken(account)
  const html = input.html || simpleTextToHtml(input.text)
  const raw = encodeMessageBody(input.subject, input.to, html, input.text, `<${crypto.randomUUID()}@speaqi.crm>`)
  const sent = await gmailApiRequest<{ id: string; threadId?: string }>(accessToken, '/users/me/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw }),
  })
  return { account_email: account.email, message_id: sent.id, thread_id: sent.threadId || null }
}

export async function getConnectedGmailAddress(supabase: any, userId: string) {
  const account = await getGmailAccount(supabase, userId)
  return account?.email || null
}

export async function findSentGmailMessageByRfc822Id(
  supabase: any,
  userId: string,
  messageIdHeader: string,
  accessTokenOverride?: string
) {
  let accessToken = accessTokenOverride
  if (!accessToken) {
    const account = await getGmailAccount(supabase, userId)
    if (!account) throw new Error('Gmail non collegato')
    accessToken = await refreshAccessToken(account)
  }
  const query = encodeURIComponent(`in:sent rfc822msgid:${messageIdHeader}`)
  const result = await gmailApiRequest<{ messages?: Array<{ id: string }> }>(
    accessToken,
    `/users/me/messages?q=${query}&maxResults=1`
  )
  return result.messages?.[0]?.id || null
}

export type SentGmailMessageInfo = {
  id: string
  threadId: string | null
  subject: string | null
  sentAt: string | null
  recipients: string[]
}

function toSentMessageInfo(message: GmailApiMessage): SentGmailMessageInfo {
  const headers = message.payload?.headers || []
  return {
    id: message.id,
    threadId: message.threadId || null,
    subject: getHeader(headers, 'subject') || null,
    sentAt: getMessageTimestamp(message, headers),
    recipients: uniqueEmails([
      getHeader(headers, 'to'),
      getHeader(headers, 'cc'),
      getHeader(headers, 'bcc'),
    ]),
  }
}

async function getMessageMetadata(accessToken: string, messageId: string) {
  const params = new URLSearchParams({ format: 'metadata' })
  for (const header of ['To', 'Cc', 'Bcc', 'Subject', 'Date']) {
    params.append('metadataHeaders', header)
  }
  return gmailApiRequest<GmailApiMessage>(
    accessToken,
    `/users/me/messages/${messageId}?${params.toString()}`
  )
}

/** Le liste Gmail restituiscono solo gli id: i metadati vanno chiesti uno a uno. */
async function fetchSentMessageInfos(accessToken: string, refs: GmailMessageRef[]) {
  const out = new Array<SentGmailMessageInfo | null>(refs.length)
  let next = 0

  async function worker() {
    while (next < refs.length) {
      const index = next++
      try {
        out[index] = toSentMessageInfo(await getMessageMetadata(accessToken, refs[index].id))
      } catch {
        // Un messaggio illeggibile non deve far fallire l'intera scansione.
        out[index] = null
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(5, refs.length) }, () => worker()))
  return out.filter((item): item is SentGmailMessageInfo => item !== null)
}

/** Un solo token per tutte le chiamate di un batch (riconciliazione bozze). */
export async function getGmailAccessToken(supabase: any, userId: string) {
  const account = await getGmailAccount(supabase, userId)
  if (!account) return null
  const accessToken = await refreshAccessToken(account)
  return { account, accessToken }
}

/** Posta inviata recente, con i destinatari: serve a capire cosa e' partito da Gmail. */
export async function listRecentSentGmailMessages(
  accessToken: string,
  options: { newerThanDays?: number; maxResults?: number } = {}
): Promise<SentGmailMessageInfo[]> {
  const days = Math.min(30, Math.max(1, Math.floor(options.newerThanDays || 7)))
  const maxResults = Math.min(200, Math.max(1, Math.floor(options.maxResults || 60)))
  const params = new URLSearchParams({
    q: `in:sent newer_than:${days}d`,
    maxResults: String(maxResults),
  })

  const list = await gmailApiRequest<{ messages?: GmailMessageRef[] }>(
    accessToken,
    `/users/me/messages?${params.toString()}`
  )

  return fetchSentMessageInfos(accessToken, list.messages || [])
}

/** Fallback mirato quando l'invio e' fuori dalla finestra scansionata. */
export async function findSentGmailMessageToRecipient(
  accessToken: string,
  recipientEmail: string,
  afterEpochSeconds?: number
): Promise<SentGmailMessageInfo | null> {
  const email = normalizeEmail(recipientEmail)
  if (!email) return null

  const clauses = ['in:sent', `(to:"${email}" OR cc:"${email}" OR bcc:"${email}")`]
  if (afterEpochSeconds && Number.isFinite(afterEpochSeconds)) {
    clauses.push(`after:${Math.floor(afterEpochSeconds)}`)
  }

  const params = new URLSearchParams({ q: clauses.join(' '), maxResults: '5' })
  const list = await gmailApiRequest<{ messages?: GmailMessageRef[] }>(
    accessToken,
    `/users/me/messages?${params.toString()}`
  )

  const messages = await fetchSentMessageInfos(accessToken, list.messages || [])

  // Il piu vecchio: e' quello che ha "consumato" la bozza.
  messages.sort(
    (left, right) => new Date(left.sentAt || 0).getTime() - new Date(right.sentAt || 0).getTime()
  )
  return messages[0] || null
}

/** Ricerca mirata per riconciliare le bozze fiere senza leggere tutta la casella Inviati. */
export async function findSentGmailDraftCandidates(accessToken: string, recipient: string, afterEpochSeconds: number, subject: string) {
  const email = normalizeEmail(recipient)
  if (!email) return []
  const escapedSubject = subject.replace(/[\\"]/g, '\\$&')
  const params = new URLSearchParams({
    q: `in:sent to:"${email}" after:${Math.floor(afterEpochSeconds)} subject:"${escapedSubject}"`, maxResults: '10',
  })
  const list = await gmailApiRequest<{ messages?: GmailMessageRef[] }>(accessToken, `/users/me/messages?${params.toString()}`)
  return fetchSentMessageInfos(accessToken, list.messages || [])
}

/** Testo realmente spedito, per allineare la bozza a quanto e' partito da Gmail. */
export async function getSentGmailMessageContent(accessToken: string, messageId: string) {
  const message = await getMessage(accessToken, messageId)
  const headers = message.payload?.headers || []
  const bodies = collectBodies(message.payload)
  const html = bodies.html.join('\n\n').trim()
  const text = bodies.plain.join('\n\n').trim() || stripHtml(html)

  return {
    ...toSentMessageInfo(message),
    subject: getHeader(headers, 'subject') || null,
    text: text || null,
    html: html || null,
  } satisfies SentGmailMessageInfo & { text: string | null; html: string | null }
}

/**
 * `true` se la bozza esiste ancora in Gmail, `false` se e' sparita (inviata o
 * cestinata), `null` se Gmail non risponde: nel dubbio non si tocca nulla.
 */
export async function gmailDraftExists(
  accessToken: string,
  gmailDraftId: string
): Promise<boolean | null> {
  const response = await fetch(
    `${GMAIL_API_BASE_URL}/users/me/drafts/${encodeURIComponent(gmailDraftId)}?format=minimal`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    }
  )

  if (response.status === 404) return false
  if (!response.ok) return null
  return true
}

export type GmailDraftSession = {
  account: GmailAccountRecord
  accessToken: string
  signature: EmailSignature | null
}

/**
 * Token e firma una volta sola: preparare 50 bozze non deve rifare 50 refresh
 * token e 50 letture della firma.
 */
export async function openGmailDraftSession(
  supabase: any,
  userId: string
): Promise<GmailDraftSession | null> {
  const account = await getGmailAccount(supabase, userId)
  if (!account) return null

  return {
    account,
    accessToken: await refreshAccessToken(account),
    signature: await loadGmailSignatureForAccount(account),
  }
}

/** Crea la bozza in Gmail, o aggiorna quella indicata. */
export async function saveContactDraftWithSession(
  session: GmailDraftSession,
  contact: { email: string; name: string },
  input: {
    subject: string
    html: string
    text: string
    appendSignature?: boolean
    gmailDraftId?: string | null
    messageIdHeader?: string
  }
): Promise<{ draftId: string; messageId: string | null }> {
  const signature = input.appendSignature === false ? null : session.signature
  const signedInput = appendEmailSignature({ html: input.html, text: input.text }, signature)
  const raw = encodeMessageBody(input.subject, contact.email, signedInput.html, signedInput.text, input.messageIdHeader)

  const result = await gmailApiRequest<{ id: string; message?: { id?: string } }>(
    session.accessToken,
    input.gmailDraftId
      ? `/users/me/drafts/${encodeURIComponent(input.gmailDraftId)}`
      : '/users/me/drafts',
    {
      method: input.gmailDraftId ? 'PUT' : 'POST',
      body: JSON.stringify({ message: { raw } }),
    }
  )

  // L'id del messaggio serve al link diretto alla finestra di composizione Gmail.
  return { draftId: result.id, messageId: result.message?.id || null }
}

export async function createContactDraft(
  supabase: any,
  userId: string,
  contact: { email: string; name: string },
  input: { subject: string; html: string; text: string; appendSignature?: boolean; messageIdHeader?: string }
): Promise<{ draftId: string; messageId: string | null } | null> {
  const session = await openGmailDraftSession(supabase, userId)
  if (!session) return null

  return saveContactDraftWithSession(session, contact, input)
}

export async function updateContactDraft(
  supabase: any,
  userId: string,
  gmailDraftId: string,
  contact: { email: string; name: string },
  input: { subject: string; html: string; text: string; appendSignature?: boolean; messageIdHeader?: string }
): Promise<{ draftId: string; messageId: string | null }> {
  const session = await openGmailDraftSession(supabase, userId)
  if (!session) throw new Error('Gmail non collegato')

  return saveContactDraftWithSession(session, contact, { ...input, gmailDraftId })
}


/** L'indirizzo scelto non è fra quelli «Invia come» verificati del Gmail collegato. */
export class GmailSendAsError extends Error {
  constructor(from: string, account: string) {
    super(`${from} non è fra gli indirizzi «Invia come» verificati di ${account}: aggiungilo in Gmail (Impostazioni → Account) o collega quella casella al CRM`)
    this.name = 'GmailSendAsError'
  }
}

/**
 * Invio da un indirizzo scelto (alias «Invia come» verificato, o la casella stessa), nello
 * stesso thread di un messaggio precedente quando c'è. Non tocca contatti né attività:
 * chi chiama registra l'esito. Un 4xx è un rifiuto; rete o 5xx sono un esito incerto.
 */
export async function sendGmailAs(
  supabase: any,
  userId: string,
  input: { from: string; fromName?: string; to: string; subject: string; text: string; html: string;
    messageIdHeader: string; threadId?: string | null; inReplyTo?: string | null }
) {
  const account = await getGmailAccount(supabase, userId)
  if (!account) throw new Error('Gmail non collegato')
  const accessToken = await refreshAccessToken(account)
  const from = normalizeEmail(input.from)
  if (from !== normalizeEmail(account.email)) {
    const aliases = await listGmailSendAs(accessToken)
    const ok = (aliases.sendAs || []).some((item) => normalizeEmail(item.sendAsEmail) === from
      && (!item.verificationStatus || item.verificationStatus === 'accepted'))
    if (!ok) throw new GmailSendAsError(from, account.email)
  }
  const fromHeader = input.fromName ? `${encodeMimeHeader(input.fromName)} <${from}>` : from
  const raw = encodeMessageBody(input.subject, input.to, input.html, input.text, input.messageIdHeader,
    { from: fromHeader, inReplyTo: input.inReplyTo || undefined })
  try {
    const sent = await gmailApiRequest<{ id: string; threadId?: string }>(accessToken, '/users/me/messages/send', {
      method: 'POST', body: JSON.stringify({ raw, ...(input.threadId ? { threadId: input.threadId } : {}) }),
    })
    return { account_email: account.email, message_id: sent.id, thread_id: sent.threadId || null }
  } catch (error) {
    if (error instanceof GmailRequestError && error.status >= 400 && error.status < 500) throw error
    throw new GmailSendOutcomeError(error instanceof Error ? error.message : 'Esito invio Gmail incerto', 'unknown', null)
  }
}

export type GmailFoundMessage = { id: string; threadId: string | null; from: string | null; subject: string | null
  text: string; sentAt: string; sent: boolean; rfcMessageId?: string | null }

function foundMessage(message: GmailApiMessage): GmailFoundMessage {
  const headers = message.payload?.headers || []
  const bodies = collectBodies(message.payload)
  const plain = bodies.plain.join('\n\n').trim()
  return {
    id: message.id, threadId: message.threadId || null,
    from: uniqueEmails([getHeader(headers, 'from')])[0] || null,
    subject: getHeader(headers, 'subject') || null,
    text: plain || stripHtml(bodies.html.join('\n\n')) || message.snippet || '',
    sentAt: getMessageTimestamp(message, headers),
    sent: (message.labelIds || []).includes('SENT'),
    rfcMessageId: getHeader(headers, 'message-id') || null,
  }
}

/**
 * Come `searchGmail`, ma elenca fino a `list` messaggi e scarica solo quelli che `seen` non
 * conosce (al massimo `fetch`): un giro che rilegge la casella non riscarica tutto ogni volta.
 */
export async function searchGmailUnseen(supabase: any, userId: string, query: string,
  options: { list?: number; fetch?: number; seen: (ids: string[]) => Promise<Set<string>> }): Promise<{ listed: number; messages: GmailFoundMessage[] }> {
  const account = await getGmailAccount(supabase, userId)
  if (!account) throw new Error('Gmail non collegato')
  const accessToken = await refreshAccessToken(account)
  const list = await listMessages(accessToken, query, Math.min(500, Math.max(1, options.list || 100)))
  const ids = (list.messages || []).map((m) => m.id)
  const known = ids.length ? await options.seen(ids) : new Set<string>()
  const fresh = ids.filter((id) => !known.has(id)).slice(0, Math.max(1, options.fetch || 30))
  const messages: GmailFoundMessage[] = []
  for (const id of fresh) messages.push(foundMessage(await getMessage(accessToken, id)))
  return { listed: ids.length, messages }
}

/** Cerca nella casella collegata (sintassi di ricerca di Gmail), al massimo `max` messaggi. */
export async function searchGmail(supabase: any, userId: string, query: string, max = 10): Promise<GmailFoundMessage[]> {
  const account = await getGmailAccount(supabase, userId)
  if (!account) throw new Error('Gmail non collegato')
  const accessToken = await refreshAccessToken(account)
  const list = await listMessages(accessToken, query, Math.min(25, Math.max(1, max)))
  const found: GmailFoundMessage[] = []
  for (const item of list.messages || []) found.push(foundMessage(await getMessage(accessToken, item.id)))
  return found
}
