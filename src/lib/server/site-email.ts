import { load } from 'cheerio'
import { safePublicUrl } from '@/lib/tourism'
import { contactLinks } from '@/lib/office/entity-enricher'
import { pickSiteEmail, type SiteEmail } from '@/lib/leadocean-emails'
import { fetchResearchPage, type ResearchFetch } from './tourism-site-crawler'

/** Testo della pagina, più gli indirizzi dei link mailto: (spesso l'email sta solo lì). */
function pageParts(html: string) {
  const $ = load(html)
  const links = $('a[href]').map((_, a) => ({ href: String($(a).attr('href') || ''), text: $(a).text().replace(/\s+/g, ' ').trim() })).get()
  const mailto = links.filter((l) => /^mailto:/i.test(l.href)).map((l) => decodeURIComponent(l.href.replace(/^mailto:/i, '').split('?')[0]))
  $('script,style,noscript,svg,iframe,template').remove()
  return { text: [$('body').text(), ...mailto].join('\n'), links }
}

/** Il fetch sicuro della ricerca Tourism: solo indirizzi pubblici, redirect ricontrollati a mano. */
async function readPage(input: string, fetcher: ResearchFetch) {
  let url = safePublicUrl(/^https?:\/\//i.test(input) ? input : `https://${input}`)
  if (!url) throw new Error('indirizzo non valido')
  for (let hop = 0; hop < 4; hop++) {
    const page = await fetcher(url)
    if (page.status >= 300 && page.status < 400) {
      const next = safePublicUrl(new URL(String(page.headers.location || ''), url).href)
      if (!next) throw new Error('redirect non valido')
      url = next; continue
    }
    if (page.status >= 400) throw new Error(`risponde ${page.status}`)
    return { url, ...pageParts(page.text) }
  }
  throw new Error('troppi redirect')
}

/**
 * La casella d'ufficio scritta sul sito di un'azienda: la home e al più due pagine di
 * contatti dello stesso sito. Non lancia mai: un sito giù è un motivo, non un errore.
 */
export async function findSiteEmail(domain: string, fetcher: ResearchFetch = fetchResearchPage): Promise<SiteEmail> {
  try {
    // Alcuni siti rispondono solo su «www.»: se il dominio nudo non va, si riprova lì.
    const home = await readPage(domain, fetcher).catch((e) => (/^www\./i.test(domain) ? Promise.reject(e) : readPage(`www.${domain}`, fetcher).catch(() => Promise.reject(e))))
    const texts = [home.text]
    let email = pickSiteEmail(home.url, texts)
    if (email && /^(info|prenotazioni|booking|contatti|contact)@/.test(email)) return { email }
    for (const link of contactLinks(home.url, home.links)) {
      try { texts.push((await readPage(link, fetcher)).text) } catch { /* una pagina di contatti giù non ferma il sito */ }
      email = pickSiteEmail(home.url, texts)
    }
    return { email }
  } catch (e) {
    const message = e instanceof Error ? e.message : 'non raggiungibile'
    return { email: null, error: /abort|timeout/i.test(message) ? 'troppo lento' : message.slice(0, 80) }
  }
}

/** Più siti insieme, al massimo `concurrency` per volta. */
export async function findSiteEmails(domains: string[], concurrency = 4, fetcher?: ResearchFetch) {
  const out: Record<string, SiteEmail> = {}
  let next = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, domains.length) }, async () => {
    while (next < domains.length) {
      const domain = domains[next++]
      out[domain] = await findSiteEmail(domain, fetcher)
    }
  }))
  return out
}
