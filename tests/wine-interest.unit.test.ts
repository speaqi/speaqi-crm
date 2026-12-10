import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeCallWindow, normalizeWinePhone, wineInterestNote, wineInterestStatus } from '../src/lib/wine-interest'
import {
  DEFAULT_WINE_PROJECT_SEQUENCE_TEMPLATES,
  normalizeWineProjectAutomationSettings,
  promisesPersonalizedDemo,
} from '../src/lib/server/wine-project-automation'

test('il telefono si scrive come viene e si tiene solo se e\' un numero', () => {
  assert.equal(normalizeWinePhone('+39 333 123 4567'), '+393331234567')
  assert.equal(normalizeWinePhone('0577/123456'), '0577123456')
  assert.equal(normalizeWinePhone('0039 333 1234567'), '+393331234567')
  assert.equal(normalizeWinePhone('123'), null)
  assert.equal(normalizeWinePhone(''), null)
})

test('una fascia oraria sconosciuta diventa «quando volete»', () => {
  assert.equal(normalizeCallWindow('mattina'), 'mattina')
  assert.equal(normalizeCallWindow('<script>'), 'quando_volete')
})

test('la nota della chiamata dice cantina, telefono e quando', () => {
  const note = wineInterestNote({ company: 'Cantina Rossi', name: 'Anna', phone: '+39333', window: 'pomeriggio', note: 'Saremo a Vinitaly' })
  assert.match(note, /Cantina Rossi/)
  assert.match(note, /\+39333/)
  assert.match(note, /pomeriggio/)
  assert.match(note, /Vinitaly/)
})

test('una richiesta di informazioni non riporta indietro una trattativa avanzata', () => {
  assert.equal(wineInterestStatus('New'), 'Interested')
  assert.equal(wineInterestStatus('Waiting'), 'Interested')
  assert.equal(wineInterestStatus('Quote'), 'Quote')
  assert.equal(wineInterestStatus('Paid'), 'Paid')
})

test('i nuovi testi non promettono una demo costruita per la cantina', () => {
  for (const template of DEFAULT_WINE_PROJECT_SEQUENCE_TEMPLATES) {
    assert.equal(promisesPersonalizedDemo(template), false, `email ${template.sequence}`)
    assert.match(template.body, /→ \[/, `email ${template.sequence} senza pulsante`)
  }
})

test('in demo generica un testo salvato che promette «la vostra cantina e\' pronta» torna al testo nuovo; uno scritto a mano resta', () => {
  const old = { sequence: 1, label: 'x', condition: 'all' as const, subject: 'Abbiamo messo {{azienda}} su Speaqi', body: 'abbiamo importato automaticamente i vini\n→ [VEDI LA VOSTRA CANTINA SU SPEAQI]' }
  const mine = { sequence: 2, label: 'y', condition: 'all' as const, subject: 'Ciao', body: 'Testo mio\n→ [GUARDA]' }
  const generic = normalizeWineProjectAutomationSettings({ sequence_templates: [old, mine] })
  assert.equal(generic.demo_mode, 'generic')
  assert.equal(generic.sequence_templates[0].subject, DEFAULT_WINE_PROJECT_SEQUENCE_TEMPLATES[0].subject)
  assert.equal(generic.sequence_templates[1].subject, 'Ciao')

  const personalized = normalizeWineProjectAutomationSettings({ demo_mode: 'speaqi', sequence_templates: [old] })
  assert.equal(personalized.sequence_templates[0].subject, old.subject)
})

test('il collaboratore si salva come nome, vuoto vale nessuno', () => {
  assert.equal(normalizeWineProjectAutomationSettings({ lead_responsible: '  Giulia ' }).lead_responsible, 'Giulia')
  assert.equal(normalizeWineProjectAutomationSettings({ lead_responsible: '' }).lead_responsible, null)
})
