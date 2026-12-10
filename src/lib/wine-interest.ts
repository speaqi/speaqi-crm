/**
 * Wine Project, demo generica: regole pure della richiesta «Richiamatemi».
 * Nessuna rete e nessun database: testate in tests/wine-interest.unit.test.ts.
 */

/** L'esempio vero che la pagina mostra: una cantina che usa gia' Speaqi. */
export const WINE_GENERIC_DEMO_EXAMPLE = {
  name: 'San Salvatore 1988',
  url: 'https://speaqi.com/sansalvatore1988',
}

export const WINE_CALL_WINDOWS = ['mattina', 'pranzo', 'pomeriggio', 'sera', 'quando_volete'] as const
export type WineCallWindow = (typeof WINE_CALL_WINDOWS)[number]

export const WINE_CALL_WINDOW_LABELS: Record<WineCallWindow, string> = {
  mattina: 'di mattina (9-12)',
  pranzo: 'all’ora di pranzo (12-14)',
  pomeriggio: 'di pomeriggio (14-18)',
  sera: 'in serata (18-20)',
  quando_volete: 'quando volete',
}

/**
 * Un numero scritto come viene («+39 333 123 4567», «0577/123456»). Si tengono
 * cifre e un + iniziale; sotto le 6 o sopra le 15 cifre non e' un telefono.
 */
export function normalizeWinePhone(value: unknown): string | null {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  const plus = raw.startsWith('+') || raw.startsWith('00')
  const digits = raw.replace(/\D/g, '').replace(/^00/, '')
  if (digits.length < 6 || digits.length > 15) return null
  return plus ? `+${digits}` : digits
}

export function normalizeCallWindow(value: unknown): WineCallWindow {
  return (WINE_CALL_WINDOWS as readonly string[]).includes(String(value)) ? (value as WineCallWindow) : 'quando_volete'
}

export function cleanWineNote(value: unknown) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600)
}

/** Nota dell'attivita' «Chiamare» e del messaggio su Telegram: tutto quello che serve per telefonare. */
export function wineInterestNote(input: {
  company?: string | null
  name?: string | null
  phone?: string | null
  window: WineCallWindow
  note?: string | null
}) {
  return [
    'Wine Project: chiede di essere richiamata dopo la demo.',
    input.company ? `Cantina: ${input.company}.` : null,
    input.name ? `Referente: ${input.name}.` : null,
    input.phone ? `Telefono: ${input.phone}.` : 'Telefono non lasciato: cercarlo in scheda o rispondere via email.',
    `Quando: ${WINE_CALL_WINDOW_LABELS[input.window]}.`,
    input.note ? `Nota: ${input.note}` : null,
  ]
    .filter(Boolean)
    .join(' ')
}

/** Uno stato chiuso non torna indietro per una richiesta di informazioni. */
export function wineInterestStatus(current?: string | null) {
  const status = String(current || '')
  return ['Closed', 'Paid', 'Call booked', 'Quote'].includes(status) ? status : 'Interested'
}
