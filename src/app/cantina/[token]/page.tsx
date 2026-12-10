import type { Metadata } from 'next'
import { createServiceRoleClient } from '@/lib/server/supabase'
import { loadWineLink, recordWineLinkVisit } from '@/lib/server/wine-interest'
import { WINE_GENERIC_DEMO_EXAMPLE } from '@/lib/wine-interest'
import { CallbackForm } from './CallbackForm'
import styles from './cantina.module.css'

export const dynamic = 'force-dynamic'

// Il token sta nel percorso: niente indicizzazione e niente referrer verso i siti esterni.
export const metadata: Metadata = {
  title: 'Speaqi per le cantine',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

type Props = { params: Promise<{ token: string }> }

const POINTS = [
  {
    title: 'Ogni vino nella lingua di chi lo assaggia',
    text: 'Il cliente inquadra il QR sulla bottiglia e trova scheda, storia e territorio in 12 lingue, da leggere o da ascoltare.',
  },
  {
    title: 'Risponde alle domande al posto vostro',
    text: 'Abbinamenti, vitigni, visite in cantina: le risposte arrivano solo da quello che avete scritto voi.',
  },
  {
    title: 'Pronto per Vinitaly e per l’estero',
    text: 'Lo stesso QR funziona allo stand, in degustazione, sugli scaffali e dall’importatore, senza rifare il sito.',
  },
]

function firstName(value: unknown) {
  return String(value || '').trim().split(/\s+/)[0] || ''
}

/**
 * Demo generica Wine Project: la pagina dove porta il pulsante delle email.
 * Mostra una cantina vera che usa gia' Speaqi e chiede solo «volete essere
 * richiamati?». Niente lettura del sito della cantina, niente passaggi per
 * speaqi.com: la richiesta va dritta nel CRM.
 */
export default async function CantinaPage({ params }: Props) {
  const { token } = await params
  const supabase = createServiceRoleClient()
  const link = await loadWineLink(supabase, token).catch(() => null)
  if (link) await recordWineLinkVisit(supabase, link)

  const company = String(link?.contact.company || '').trim()
  const name = firstName(link?.contact.name)

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <img src="/deck/logo.png" alt="Speaqi" className={styles.logo} />
      </header>

      <section className={styles.hero}>
        <p className={styles.kicker}>{name ? `Buongiorno ${name}` : 'Speaqi per le cantine'}</p>
        <h1>
          Il racconto dei vostri vini,
          <br />
          in ogni lingua.
        </h1>
        <p className={styles.lead}>
          {company ? `Ecco come funzionerebbe per ${company}: ` : 'Ecco come funziona: '}
          vi mostriamo una cantina che usa già Speaqi. Se vi interessa, lasciateci il numero e vi richiamiamo noi.
        </p>
        <a href="#richiamatemi" className={styles.ctaTop}>Voglio essere richiamato</a>
      </section>

      <section className={styles.example} aria-labelledby="esempio">
        <div className={styles.exampleText}>
          <p className={styles.kicker}>Un esempio vero</p>
          <h2 id="esempio">{WINE_GENERIC_DEMO_EXAMPLE.name}</h2>
          <p>
            Questa è la pagina che vede un cliente quando inquadra il QR. Provate a cambiare lingua, ad aprire un vino,
            ad ascoltarne il racconto.
          </p>
          <a href={WINE_GENERIC_DEMO_EXAMPLE.url} target="_blank" rel="noopener noreferrer" className={styles.ghost}>
            Apri l’esempio a schermo intero ↗
          </a>
        </div>
        <div className={styles.phone}>
          <iframe
            src={WINE_GENERIC_DEMO_EXAMPLE.url}
            title={`Esempio: ${WINE_GENERIC_DEMO_EXAMPLE.name} su Speaqi`}
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        </div>
      </section>

      <section className={styles.points}>
        {POINTS.map((point) => (
          <div key={point.title}>
            <h3>{point.title}</h3>
            <p>{point.text}</p>
          </div>
        ))}
      </section>

      <section id="richiamatemi" className={styles.formSection}>
        <h2>Vi richiamiamo noi</h2>
        <p>Dieci minuti al telefono per capire come sarebbe per {company || 'la vostra cantina'}. Nessun impegno.</p>
        {link ? (
          <CallbackForm token={token} defaultPhone={String(link.contact.phone || '')} defaultName={String(link.contact.name || '')} />
        ) : (
          <p className={styles.notice}>
            Questo link non è più valido. Rispondete pure all’email che avete ricevuto: vi richiamiamo noi.
          </p>
        )}
      </section>

      <footer className={styles.footer}>Speaqi di TheBestItaly · P.IVA 10831191217</footer>
    </div>
  )
}
