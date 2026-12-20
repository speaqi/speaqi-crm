import { NextRequest } from 'next/server'
import { requireAutomation } from '@/lib/server/automation-auth'
import { createServiceRoleClient } from '@/lib/server/supabase'
import { errorMessage } from '@/lib/server/http'
import { enrichSiteEmails } from '@/lib/server/gift-campaign'

/** Email d'ufficio lette dai siti di enti ed espositori italiani senza email (un tentativo per ente). */
export async function POST(request: NextRequest) {
  const auth = requireAutomation(request)
  if ('response' in auth) return auth.response
  const body = await request.json().catch(() => ({}))
  try {
    const result = await enrichSiteEmails(createServiceRoleClient(), auth.context.workspaceUserId, { limit: Number(body.limit) || 24 })
    return Response.json({ ok: true, ...result })
  } catch (error) {
    return Response.json({ ok: false, error: errorMessage(error, 'Lettura dei siti non riuscita') }, { status: 500 })
  }
}
