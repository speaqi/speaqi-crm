import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeDistribution } from '../src/lib/office/distribution-stats'

const base = { agentEnabled: true, autopilot: false, sendEnabled: true, schedulerEnabled: true, schedulerJobs: null }

test('i numeri contano oggi nel fuso di Roma e i sette giorni', () => {
  const now = Date.parse('2026-12-10T10:00:00Z')
  const stats = summarizeDistribution({
    ...base,
    now,
    outreach: [{ status: 'active', step: 1 }, { status: 'replied', step: 2 }, { status: 'bounced', step: 1 }],
    messages: [
      { status: 'sent', step: 1, sent_at: '2026-12-10T08:30:00Z' },
      { status: 'sent', step: 1, sent_at: '2026-12-09T22:30:00Z' }, // 23:30 a Roma: ieri
      { status: 'sent', step: 1, sent_at: '2026-11-20T08:00:00Z' },
      { status: 'pending', step: 1 },
      { status: 'failed', step: 1, error: 'Gmail non collegato', updated_at: '2026-12-10T09:00:00Z' },
    ],
  })
  assert.equal(stats.messages.sent_today, 1)
  assert.equal(stats.messages.sent_week, 2)
  assert.equal(stats.outreach.replied, 1)
  assert.equal(stats.errors[0].error, 'Gmail non collegato')
  assert.match(stats.blockers.join(' '), /aspettano il tuo/)
})

test('dice cosa blocca: agente spento, invio spento, job mancanti, migration', () => {
  const stats = summarizeDistribution({
    ...base,
    agentEnabled: false,
    sendEnabled: false,
    schedulerJobs: 'backup',
    tablesMissing: true,
    outreach: [],
    messages: [],
  })
  const text = stats.blockers.join('\n')
  assert.match(text, /migration/)
  assert.match(text, /office-distribution/)
  assert.match(text, /distribution-outreach/)
  assert.match(text, /agente è spento/)
  assert.match(text, /DISTRIBUTION_SEND_ENABLED/)
})

test('con tutto a posto non ci sono blocchi', () => {
  const stats = summarizeDistribution({ ...base, schedulerJobs: 'backup,office-distribution,distribution-outreach', outreach: [], messages: [] })
  assert.deepEqual(stats.blockers, [])
})
