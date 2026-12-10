/**
 * «Descrivi cosa cerchi» della pagina /leadocean: il modello propone i filtri,
 * il codice tiene solo quello che LeadOcean accetta. Puro, testato in
 * tests/leadocean-import.unit.test.ts.
 */
import industries from '@/lib/leadocean-industries.json'

export type LeadOceanPlan = {
  kind: 'companies' | 'people'
  industries: string[]
  keywords: string[]
  countries: string[]
  cities: string[]
  titles: string[]
  explanation: string
}

const INDUSTRY_SET = new Map((industries as string[]).map((name) => [name.toLowerCase(), name]))

const list = (value: unknown, max: number, len = 80) =>
  Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string').map((item) => item.trim().slice(0, len)).filter(Boolean))].slice(0, max)
    : []

/** Tiene solo settori dell'elenco di LeadOcean (un settore inventato non troverebbe niente). */
export function acceptPlan(raw: unknown): LeadOceanPlan {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    kind: r.kind === 'people' ? 'people' : 'companies',
    industries: list(r.industries, 12, 120).map((name) => INDUSTRY_SET.get(name.toLowerCase())).filter((name): name is string => Boolean(name)),
    keywords: list(r.keywords, 20, 60),
    countries: [...new Set(list(r.countries, 20, 10).filter((code) => /^[A-Za-z]{2}$/.test(code)).map((code) => code.toUpperCase()))].slice(0, 10),
    cities: list(r.cities, 10, 60),
    titles: r.kind === 'people' ? list(r.titles, 10, 80) : [],
    explanation: typeof r.explanation === 'string' ? r.explanation.trim().slice(0, 600) : '',
  }
}

export const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'industries', 'keywords', 'countries', 'cities', 'titles', 'explanation'],
  properties: {
    kind: { type: 'string', enum: ['companies', 'people'] },
    industries: { type: 'array', items: { type: 'string' } },
    keywords: { type: 'array', items: { type: 'string' } },
    countries: { type: 'array', items: { type: 'string' } },
    cities: { type: 'array', items: { type: 'string' } },
    titles: { type: 'array', items: { type: 'string' } },
    explanation: { type: 'string' },
  },
}

export function planPrompt(request: string) {
  return [
    'Sei l\'assistente di ricerca di un CRM che usa il database B2B LeadOcean (aziende e persone di tutto il mondo).',
    'Traduci la richiesta dell\'utente in filtri di ricerca. Rispondi solo con il JSON richiesto.',
    'Regole:',
    '- kind: "companies" se cerca aziende/attività/locali; "people" solo se chiede persone, ruoli o referenti.',
    '- industries: TUTTI i settori pertinenti, scelti SOLO da questo elenco, scritti identici. Includi anche quelli vicini (per «pub»: bar, ristoranti, birrifici, intrattenimento…). Massimo 12.',
    "- I settori e le parole chiave si sommano in AND: un'azienda deve stare in uno dei settori E usare una delle parole. Non mettere settori troppo generici se le parole chiave non bastano a restringere.",
    "- keywords: parole che l'azienda userebbe per descriversi, in inglese e nelle lingue dei paesi richiesti (per «pub»: pub, irish pub, birreria, brewpub, gastropub, cocktail bar…). Frasi brevi, massimo 20.",
    "- countries: codici ISO a due lettere del paese in cui HANNO SEDE le aziende (o vivono le persone), solo se la richiesta lo dice (Italia = IT). Una destinazione che vendono o di cui parlano NON è un paese di sede: «agenzie tedesche che vendono l'Italia» = solo DE, e «Italia» va nelle keywords. Altrimenti vuoto.",
    '- cities: città solo se nominate.',
    '- titles: ruoli solo per kind "people" (es. "Owner", "General Manager", "Titolare").',
    '- explanation: una o due frasi in italiano su cosa hai scelto e perché.',
    '',
    `Elenco dei settori: ${(industries as string[]).join(' | ')}`,
    '',
    `Richiesta: ${request}`,
  ].join('\n')
}

/** Quante parole chiave accetta una ricerca: oltre, LeadOcean diventa lento e i risultati rumorosi. */
export const MAX_KEYWORDS = 60

/**
 * Un elenco incollato («hamburger / pub / birreria…», una per riga o separate da virgole)
 * diventa direttamente l'elenco di parole chiave, senza passare dal modello.
 * Restituisce null se il testo è una frase da far capire al modello.
 */
export function parseKeywordList(text: string): string[] | null {
  const parts = text
    .split(/[\n;,|]+/)
    .map((part) => part.replace(/^[\s\-–•*·\d.)]+/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  if (parts.length < 3) return null
  // Una frase spezzata dalle virgole ha pezzi lunghi: non è un elenco.
  if (parts.some((part) => part.length > 40 || part.split(' ').length > 4)) return null
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of parts) {
    const key = part.toLocaleLowerCase('it')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(part)
  }
  return out.slice(0, MAX_KEYWORDS)
}
