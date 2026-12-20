import { createServiceRoleClient } from '../supabase'
import { checkGiftReplies } from '../gift-campaign'
import type { AgentHandler } from '../office-agents'

/**
 * Agente «Risposte newsletter»: ogni 15 minuti legge le risposte alla newsletter regalo arrivate
 * nella casella Gmail del CRM, le classifica e scrive la replica. Non invia: la replica va su
 * Telegram con «Approva e invia» (o parte da sola con `settings.autopilot`), e la spedisce il job
 * `gift-campaign`. Chi vuole parlare diventa un contatto con una chiamata.
 */
export function giftRepliesHandler(admin: any, options: { now?: () => Date } = {}): AgentHandler {
  return async (ctx) => {
    const r = await checkGiftReplies(admin, ctx, options.now?.() || new Date())
    const errors = r.errors.length ? ` Problemi: ${r.errors.slice(0, 3).join('; ')}.` : ''
    return { summary: `Letti ${r.read} messaggi nuovi (${r.matched} della newsletter): ${r.proposals} repliche da approvare, ${r.leads} da chiamare, ${r.stopped} no o disiscritti, ${r.bounced} non recapitate.${errors}` }
  }
}
export const runGiftReplies: AgentHandler = (ctx) => giftRepliesHandler(createServiceRoleClient())(ctx)
