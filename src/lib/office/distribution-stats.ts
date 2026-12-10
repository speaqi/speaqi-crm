/**
 * Agente Distribuzione: i numeri del giro in un riquadro (Ufficio → Squadra).
 * Puro: riceve le righe gia' lette e le riassume. Test in
 * tests/distribution-stats.unit.test.ts.
 */

export type OutreachRow = { status: string; step: number; reply?: unknown; stop_reason?: string | null; updated_at?: string | null; email?: string | null }
export type OutreachMessageRow = { status: string; step: number; sent_at?: string | null; error?: string | null; updated_at?: string | null; created_at?: string | null }

export type DistributionStats = {
  outreach: { total: number; active: number; replied: number; bounced: number; stopped: number; completed: number }
  messages: { waiting_approval: number; approved: number; sent: number; sent_today: number; sent_week: number; failed: number; unknown: number }
  /** Ultimi errori d'invio, i piu' recenti per primi (al massimo 5). */
  errors: Array<{ at: string | null; error: string }>
  /** Problemi di configurazione da sistemare prima che parta qualcosa. */
  blockers: string[]
}

/** Giorno italiano (YYYY-MM-DD) di un istante: «oggi» vale come a Roma. */
export function romeDay(value: string | number | Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
}

export function summarizeDistribution(input: {
  outreach: OutreachRow[]
  messages: OutreachMessageRow[]
  now?: number
  agentEnabled: boolean | null
  autopilot: boolean
  sendEnabled: boolean
  schedulerEnabled: boolean
  schedulerJobs: string | null
  tablesMissing?: boolean
}): DistributionStats {
  const now = input.now ?? Date.now()
  const today = romeDay(now)
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000
  const count = <T,>(rows: T[], test: (row: T) => boolean) => rows.filter(test).length

  const outreach = {
    total: input.outreach.length,
    active: count(input.outreach, (row) => row.status === 'active'),
    replied: count(input.outreach, (row) => row.status === 'replied'),
    bounced: count(input.outreach, (row) => row.status === 'bounced'),
    stopped: count(input.outreach, (row) => row.status === 'stopped'),
    completed: count(input.outreach, (row) => row.status === 'completed'),
  }
  const sent = input.messages.filter((row) => row.status === 'sent' && row.sent_at)
  const messages = {
    waiting_approval: count(input.messages, (row) => row.status === 'pending'),
    approved: count(input.messages, (row) => row.status === 'approved'),
    sent: sent.length,
    sent_today: count(sent, (row) => romeDay(row.sent_at!) === today),
    sent_week: count(sent, (row) => new Date(row.sent_at!).getTime() >= weekAgo),
    failed: count(input.messages, (row) => row.status === 'failed'),
    unknown: count(input.messages, (row) => row.status === 'unknown'),
  }
  const errors = input.messages
    .filter((row) => (row.status === 'failed' || row.status === 'unknown') && row.error)
    .sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')))
    .slice(0, 5)
    .map((row) => ({ at: row.updated_at || row.created_at || null, error: String(row.error) }))

  const blockers: string[] = []
  if (input.tablesMissing) blockers.push('Mancano le migration della distribuzione (20261125124105, 20261126155013, 20261127154008).')
  if (!input.schedulerEnabled) blockers.push('Il pianificatore è spento: su Railway AUTOMATION_SCHEDULER_ENABLED=true.')
  else if (input.schedulerJobs) {
    const jobs = input.schedulerJobs.split(',').map((job) => job.trim())
    for (const job of ['office-distribution', 'distribution-outreach']) {
      if (!jobs.includes(job)) blockers.push(`AUTOMATION_SCHEDULER_JOBS non contiene ${job}.`)
    }
  }
  if (input.agentEnabled === false) blockers.push('L’agente è spento: nessuna email nuova viene preparata.')
  if (!input.sendEnabled) blockers.push('DISTRIBUTION_SEND_ENABLED non è true: le email approvate non partono.')
  if (!input.autopilot && messages.waiting_approval > 0) {
    blockers.push(`${messages.waiting_approval} email aspettano il tuo «Approva e invia» (pilota).`)
  }

  return { outreach, messages, errors, blockers }
}
