import { NextRequest } from 'next/server'
import { requireAutomation } from '@/lib/server/automation-auth'
import { createServiceRoleClient } from '@/lib/server/supabase'
import { errorMessage } from '@/lib/server/http'
import { sendApprovedGiftReplies } from '@/lib/server/gift-campaign'

/**
 * Newsletter regalo: invia le repliche approvate (su Telegram o nell'Ufficio), nello stesso thread
 * della risposta ricevuta. Senza GIFT_SEND_ENABLED=true non parte niente. Workspace dall'ambiente.
 */
export async function POST(request: NextRequest) {
  const auth = requireAutomation(request)
  if ('response' in auth) return auth.response
  const body = await request.json().catch(() => ({}))
  try {
    const result = await sendApprovedGiftReplies(createServiceRoleClient(), auth.context.workspaceUserId, { limit: Number(body.limit) || 10, dryRun: body.dry_run === true })
    return Response.json({ ok: true, ...result })
  } catch (error) {
    return Response.json({ ok: false, error: errorMessage(error, 'Invio non riuscito') }, { status: 500 })
  }
}
