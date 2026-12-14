// Listino dei pacchetti di guide per tour operator, DMC e agenzie (decisione del titolare,
// 14/12/2026): prezzo al pubblico 14,90 €, all'ingrosso a scaglioni di quantità. Un posto solo:
// lo leggono testi, preventivi e lotti di codici. Le email NON dicono i prezzi all'ingrosso
// («a una frazione del prezzo al pubblico»): si quotano dopo la telefonata.

/** Prezzo al pubblico di una guida, IVA inclusa, in centesimi. */
export const GUIDE_RETAIL_PRICE_CENTS = 1490

export type PackageTier = { min: number; unitCents: number }

/** Dal più grande al più piccolo: vale il primo scaglione raggiunto. */
export const GUIDE_PACKAGE_TIERS: readonly PackageTier[] = Object.freeze([
  { min: 1000, unitCents: 300 },
  { min: 200, unitCents: 400 },
  { min: 50, unitCents: 500 },
])

/** Il pacchetto più piccolo che si vende. */
export const GUIDE_PACKAGE_MIN = GUIDE_PACKAGE_TIERS[GUIDE_PACKAGE_TIERS.length - 1].min

export type PackageQuote = {
  quantity: number
  unitCents: number
  totalCents: number
  retailTotalCents: number
  /** Sconto sul prezzo al pubblico, in punti percentuali interi. */
  discountPercent: number
  /** Quante guide mancano allo scaglione successivo (null se è già il migliore). */
  toNextTier: { quantity: number; unitCents: number } | null
}

/** Il prezzo di un pacchetto; null sotto il minimo. */
export function quoteGuidePackage(quantity: number): PackageQuote | null {
  const q = Math.floor(Number(quantity))
  if (!Number.isFinite(q) || q < GUIDE_PACKAGE_MIN) return null
  const tier = GUIDE_PACKAGE_TIERS.find((t) => q >= t.min)!
  const better = [...GUIDE_PACKAGE_TIERS].reverse().find((t) => t.min > q) || null
  const totalCents = q * tier.unitCents
  const retailTotalCents = q * GUIDE_RETAIL_PRICE_CENTS
  return {
    quantity: q,
    unitCents: tier.unitCents,
    totalCents,
    retailTotalCents,
    discountPercent: Math.round((1 - tier.unitCents / GUIDE_RETAIL_PRICE_CENTS) * 100),
    toNextTier: better ? { quantity: better.min - q, unitCents: better.unitCents } : null,
  }
}

/** «14,90 €»: separatori scritti a mano, Node e browser non concordano. */
export function formatEuroCents(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.round(cents))
  const units = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sign}${units},${String(abs % 100).padStart(2, '0')} €`
}

/** Il listino in righe leggibili, per la scheda del preventivo o per Telegram. */
export function guidePackagePriceList(): string[] {
  const tiers = [...GUIDE_PACKAGE_TIERS].reverse()
  return tiers.map((t, i) => {
    const next = tiers[i + 1]
    const range = next ? `da ${t.min} a ${next.min - 1} guide` : `da ${t.min} guide in su`
    return `${range}: ${formatEuroCents(t.unitCents)} a guida`
  })
}
