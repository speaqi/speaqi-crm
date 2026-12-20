'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCRMContext } from '@/components/layout/CRMContext'

/** Le schede dell'area Marketing: la coda delle email, le email ai partner e le idee per le guide. */
export function MarketingNav() {
  const pathname = usePathname()
  const { isAdmin } = useCRMContext()
  const onIdeas = pathname.startsWith('/marketing/idee')
  const onPartner = pathname.startsWith('/marketing/partner')
  const onGift = pathname.startsWith('/marketing/regalo')
  const onQueue = !onIdeas && !onPartner && !onGift

  return (
    <nav className="marketing-switch" aria-label="Area Marketing">
      <Link href="/marketing" className={onQueue ? 'active' : ''} aria-current={onQueue ? 'page' : undefined}>
        ✉️ Coda email
      </Link>
      {isAdmin && (
        <Link href="/marketing/partner" className={onPartner ? 'active' : ''} aria-current={onPartner ? 'page' : undefined}>
          🤝 Email ai partner
        </Link>
      )}
      {isAdmin && (
        <Link href="/marketing/regalo" className={onGift ? 'active' : ''} aria-current={onGift ? 'page' : undefined}>
          🎁 Newsletter regalo
        </Link>
      )}
      {/* Le idee sono un piano interno: solo il titolare (il resto lo blocca il layout e l'API). */}
      {isAdmin && (
        <Link href="/marketing/idee" className={onIdeas ? 'active' : ''} aria-current={onIdeas ? 'page' : undefined}>
          💡 Idee per le guide
        </Link>
      )}
    </nav>
  )
}
