import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GUIDE_PACKAGE_MIN, formatEuroCents, guidePackagePriceList, quoteGuidePackage } from '../src/lib/guide-packages'
import { buildDistributionMessage, packagesFit, phoneFromText } from '../src/lib/office/distribution-outreach'
import { distributionSettings } from '../src/lib/server/distribution-outreach'

test('listino: 5 € da 50, 4 € da 200, 3 € da 1.000', () => {
  assert.equal(GUIDE_PACKAGE_MIN, 50)
  assert.equal(quoteGuidePackage(49), null)
  assert.equal(quoteGuidePackage(50)!.unitCents, 500)
  assert.equal(quoteGuidePackage(199)!.unitCents, 500)
  const q = quoteGuidePackage(200)!
  assert.equal(q.unitCents, 400)
  assert.equal(q.totalCents, 80_000)
  assert.equal(q.retailTotalCents, 298_000)
  assert.equal(q.discountPercent, 73)
  assert.deepEqual(q.toNextTier, { quantity: 800, unitCents: 300 })
  assert.equal(quoteGuidePackage(1500)!.unitCents, 300)
  assert.equal(quoteGuidePackage(1500)!.toNextTier, null)
  assert.equal(formatEuroCents(1490), '14,90 €')
  assert.equal(formatEuroCents(298_000), '2.980,00 €')
  assert.deepEqual(guidePackagePriceList(), ['da 50 a 199 guide: 5,00 € a guida', 'da 200 a 999 guide: 4,00 € a guida', 'da 1000 guide in su: 3,00 € a guida'])
})

test('pacchetti: solo tour operator, DMC e agenzie in italiano', () => {
  assert.equal(packagesFit('operator', 'it'), true)
  assert.equal(packagesFit('agency', 'it'), true)
  assert.equal(packagesFit('transport', 'it'), false)
  assert.equal(packagesFit('operator', 'en'), false)
})

test('email dei pacchetti: prezzo al pubblico sì, prezzi all’ingrosso mai', () => {
  for (const step of [1, 2, 3]) {
    const m = buildDistributionMessage({ step, language: 'it', segment: 'operator', guideSlug: 'roma', guides: ['napoli'], offer: 'packages' })
    assert.ok(!/[345],00 €|\b[345] ?€|20%/.test(m.body), m.body)
    assert.ok(m.subject.includes('prezzo da operatore'))
    if (step < 3) assert.ok(m.body.includes('14,90 €'))
    if (step === 1) assert.ok(/numero/.test(m.body) && /guides\.speaqi\.com\/roma/.test(m.body))
    if (step > 1) assert.ok(m.subject.startsWith('Re: '))
  }
  const en = buildDistributionMessage({ step: 1, language: 'en', segment: 'agency', guideSlug: 'roma', offer: 'packages' })
  assert.ok(en.body.includes('fraction') && !/[345]\.00/.test(en.body))
})

test('telefono dalla risposta, niente P.IVA né date', () => {
  assert.equal(phoneFromText('Ci chiami pure al 06 1234 5678, grazie'), '06 1234 5678')
  assert.equal(phoneFromText('Mario\nTel. +39 333 123 4567\nP.IVA 01234567890'), '+39 333 123 4567')
  assert.equal(phoneFromText('P.IVA 01234567890'), null)
  assert.equal(phoneFromText('Ci sentiamo il 12/01/2027'), null)
  assert.equal(phoneFromText(''), null)
})

test('impostazioni: pacchetti accesi, prima gli italiani', () => {
  const s = distributionSettings({})
  assert.equal(s.packages, true)
  assert.equal(s.foreign, false)
  assert.equal(distributionSettings({ packages: false, foreign: true, daily_new: 20 }).packages, false)
  assert.equal(distributionSettings({ daily_new: 20 }).dailyNew, 20)
})
