import { NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/server/supabase'
import { errorMessage } from '@/lib/server/http'
import { backupDegraded, runDatabaseBackup } from '@/lib/server/backup'
import { validateAutomationSecret } from '@/lib/server/automation-auth'

// Il dump viene costruito in memoria: niente cache, niente prerender.
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function POST(request: NextRequest) {
  if (!validateAutomationSecret(request)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const keep = Number.isFinite(Number(body.keep)) ? Number(body.keep) : undefined
    const admin = createServiceRoleClient()
    const result = await runDatabaseBackup(admin, {
      keep,
      email: typeof body.email === 'string' ? body.email : undefined,
      // send_email:false serve per verificare dump e Storage senza spedire nulla.
      sendEmail: body.send_email === false ? false : undefined,
    })

    // Dopo il backup: lo storico di Tourism Intelligence oltre 30 giorni si toglie.
    // Non e' nel backup e da solo riempiva il database del piano Free (0,5 GB).
    const revisions = await pruneTourismRevisions(admin)

    // Storage, R2 o email falliti, o nessuna copia fuori da Supabase, non sono un successo.
    const degraded = backupDegraded(result)

    // r2 subito dopo ok: e' la riga che si cerca, e la risposta e lunga (una voce per tabella).
    const { r2, ...rest } = result
    return Response.json({ ok: !degraded, r2, revisions, ...rest }, { status: degraded ? 500 : 200 })
  } catch (error) {
    return Response.json({ error: errorMessage(error, 'Backup non riuscito') }, { status: 500 })
  }
}

/** Toglie le revisioni di Tourism Intelligence piu' vecchie di 30 giorni. Non fa mai fallire il backup. */
async function pruneTourismRevisions(admin: ReturnType<typeof createServiceRoleClient>) {
  const before = new Date(Date.now() - 30 * 86_400_000).toISOString()
  try {
    const { error, count } = await admin
      .from('tourism_revisions')
      .delete({ count: 'exact' })
      .lt('created_at', before)
    return error ? `errore: ${error.message}` : count ?? 0
  } catch (error) {
    return `errore: ${errorMessage(error, 'pulizia non riuscita')}`
  }
}
