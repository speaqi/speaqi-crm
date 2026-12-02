/**
 * Un solo fornitore per i modelli del CRM: OpenRouter (dal 2/12/2026).
 *
 * Prima le funzioni AI fuori dall'Ufficio (bozze email, orchestratore, comandi
 * vocali, To Do da Telegram, OCR dei bigliettini, Tourism, Agency, presentazioni)
 * chiamavano OpenAI diretto con `OPENAI_API_KEY`. Da novembre quell'account era
 * senza credito e rispondeva «429 You have no credits remaining»: tutte ferme.
 *
 * OpenRouter espone le stesse API (Chat Completions e Responses, con JSON
 * strict, immagini, PDF e ricerca web: provate il 2/12/2026), quindi cambiano
 * solo indirizzo, chiave e nome del modello. I nomi scritti nelle env restano
 * validi: `gpt-5-mini` diventa `openai/gpt-5-mini`.
 */

export const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1'

/** La chiave OpenRouter del CRM, o `undefined`. */
export function aiApiKey(): string | undefined {
  return process.env.OPENROUTER_API_KEY?.trim() || undefined
}

export function aiConfigured(): boolean {
  return Boolean(aiApiKey())
}

/** `gpt-5-mini` → `openai/gpt-5-mini`; un id con `/` resta com'e'; uno snapshot datato perde la data. */
export function toOpenRouterModel(model: string): string {
  const trimmed = model.trim()
  return trimmed.includes('/') ? trimmed : `openai/${trimmed.replace(/-\d{4}-\d{2}-\d{2}$/, '')}`
}

/** Il primo modello valorizzato fra quelli dati (env, poi default), nel formato OpenRouter. */
export function aiModel(...candidates: Array<string | null | undefined>): string {
  const chosen = candidates.find((value) => typeof value === 'string' && value.trim())
  if (!chosen) throw new Error('Nessun modello indicato')
  return toOpenRouterModel(chosen)
}

export function aiUrl(path: 'responses' | 'chat/completions'): string {
  return `${OPENROUTER_API_BASE}/${path}`
}
