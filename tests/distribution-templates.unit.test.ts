import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultTemplate, renderTemplate, replyRate, summarizeTemplateStats, validateTemplate, versionKey } from '../src/lib/office/distribution-templates'
import { buildDistributionMessage } from '../src/lib/office/distribution-outreach'

const base = { step: 1, language: 'it' as const, segment: 'operator' as const, guideSlug: 'roma', guides: ['napoli'], offer: 'packages' as const }

test('i testi standard passano le regole', () => {
  for (const language of ['it', 'en'] as const) for (const step of [1, 2, 3]) {
    const t = defaultTemplate('packages', language, step)
    assert.deepEqual(validateTemplate({ step, subject: t.subject, body: t.body }), [], `${language} ${step}`)
  }
})

test('un testo modificato sostituisce lo standard; i segnaposto si riempiono', () => {
  const m = buildDistributionMessage(base, { subject: 'Proposta per {{citta}}', body: 'Buongiorno,\n\n{{apertura}}\n\nParliamo di {{guida}}: {{link}}. Prezzo al pubblico {{prezzo_pubblico}}.\n\n{{opt_out}}\n\n{{firma}}' })
  assert.equal(m.subject, 'Proposta per di Roma e di Napoli')
  assert.ok(m.body.includes('le guide di Roma e di Napoli: https://guides.speaqi.com/roma'))
  assert.ok(m.body.includes('14,90 €'))
  assert.ok(!m.body.includes('{{'))
  assert.ok(!/\n{3,}/.test(m.body), 'senza apertura non resta un buco')
})

test('i promemoria rispondono all’oggetto della prima email inviata', () => {
  const m = buildDistributionMessage({ ...base, step: 2, threadSubject: 'Re: Oggetto vecchio' }, null)
  assert.equal(m.subject, 'Re: Oggetto vecchio')
  const fallback = buildDistributionMessage({ ...base, step: 2 }, null)
  assert.ok(fallback.subject.startsWith('Re: Le guide di Roma'))
})

test('regole: niente prezzi a mano, niente link estranei, firma e opt-out obbligatori', () => {
  const ok = '{{guida}} ' + 'x'.repeat(90) + '\n\n{{opt_out}}\n\n{{firma}}'
  assert.deepEqual(validateTemplate({ step: 2, body: ok }), [])
  assert.ok(validateTemplate({ step: 2, body: ok + ' a 4 € a guida' }).some((e) => e.includes('euro')))
  assert.ok(validateTemplate({ step: 2, body: ok + ' sconto del 70%' }).some((e) => e.includes('euro')))
  assert.ok(validateTemplate({ step: 2, body: ok + ' https://example.com' }).some((e) => e.includes('link')))
  assert.deepEqual(validateTemplate({ step: 2, body: ok + ' https://guides.speaqi.com/roma' }), [])
  assert.ok(validateTemplate({ step: 2, body: ok.replace('{{opt_out}}', '') }).some((e) => e.includes('opt_out')))
  assert.deepEqual(validateTemplate({ step: 3, body: ok.replace('{{opt_out}}', '') }), [])
  assert.ok(validateTemplate({ step: 2, body: ok.replace('{{firma}}', '') }).some((e) => e.includes('firma')))
  assert.ok(validateTemplate({ step: 2, body: ok + ' {{sconto}}' }).some((e) => e.includes('sconosciuti')))
  assert.ok(validateTemplate({ step: 1, subject: '', body: ok }).some((e) => e.includes('oggetto')))
  const r = renderTemplate({ subject: null, body: 'a {{guida}} b' }, { guida: 'X' } as any)
  assert.equal(r.body, 'a X b')
})

test('numeri per versione: la risposta va all’ultima email ricevuta', () => {
  const stats = summarizeTemplateStats([
    { outreach_id: 'a', step: 1, status: 'sent', template_id: 't1' },
    { outreach_id: 'a', step: 2, status: 'sent', template_id: null },
    { outreach_id: 'b', step: 1, status: 'sent', template_id: 't1' },
    { outreach_id: 'c', step: 1, status: 'sent', template_id: null },
    { outreach_id: 'd', step: 1, status: 'failed', template_id: 't1' },
    { outreach_id: 'e', step: 1, status: 'sent', template_id: 't1' },
    { outreach_id: 'r', step: 1, status: 'sent', template_id: 't1' },
  ], [
    { id: 'a', status: 'replied', step: 2, offer: 'packages', language: 'it', reply: { kind: 'reply' } },
    { id: 'b', status: 'stopped', step: 1, offer: 'packages', language: 'it', reply: { kind: 'not_interested' } },
    { id: 'c', status: 'bounced', step: 1, offer: 'packages', language: 'it', reply: { kind: 'bounce' } },
    { id: 'd', status: 'active', step: 0, offer: 'packages', language: 'it', reply: null },
    { id: 'e', status: 'active', step: 1, offer: 'packages', language: 'it', reply: null },
    { id: 'r', status: 'replied', step: 1, offer: 'resale', language: 'it', reply: { kind: 'reply' } },
  ])
  assert.deepEqual(stats.t1, { sent: 3, replies: 1, interested: 0, not_interested: 1, unsubscribed: 0, bounced: 0 })
  assert.deepEqual(stats[versionKey(null, 'it', 2)], { sent: 1, replies: 1, interested: 1, not_interested: 0, unsubscribed: 0, bounced: 0 })
  assert.equal(stats[versionKey(null, 'it', 1)].bounced, 1)
  assert.equal(replyRate(stats.t1), 33)
  assert.equal(replyRate(undefined), null)
})
