import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyCompany, cleanDomain, toCsv, toTourismRecord } from '../src/lib/leadocean-import'

test('il classificatore riconosce il mestiere come lo script del 27/11', () => {
  assert.equal(classifyCompany('Sorrento Incoming Srl', ''), 'dmc')
  assert.equal(classifyCompany('Viaggi Rossi', 'Agenzia di viaggi a Bari'), 'travel_agency')
  assert.equal(classifyCompany('Napoli Walking', 'Visite guidate e tour a piedi'), 'tourism_supplier')
  assert.equal(classifyCompany('Hotel Bellavista', ''), 'accommodation')
  assert.equal(classifyCompany('Studio Legale Bianchi', 'Diritto civile'), null)
})

test('un dominio di portale o social non vale come sito', () => {
  assert.equal(cleanDomain('https://www.Example.it/path'), 'example.it')
  assert.equal(cleanDomain('facebook.com'), null)
  assert.equal(cleanDomain('pippo.wixsite.com'), null)
})

test('il record entra non verificato, con sede, dominio e prova della fonte', () => {
  const out = toTourismRecord({ id: 'c1', name: 'Amalfi Coast DMC', domain: 'amalficoastdmc.com', country: 'it', city: 'Amalfi', industry: 'Travel Arrangements', description: 'Destination management company', linkedin: 'https://www.linkedin.com/company/acdmc' })
  assert.ok('record' in out)
  if (!('record' in out)) return
  assert.equal(out.record.type_code, 'dmc')
  assert.equal(out.record.country_code, 'IT')
  assert.equal(out.record.website, 'https://amalficoastdmc.com/')
  assert.equal(out.record.details.hq_city, 'Amalfi')
  assert.equal(out.record.evidence.source_url, 'https://www.linkedin.com/company/acdmc')
  assert.equal(out.record.external_ids.leadocean, 'c1')
})

test('senza sito, paese o attività turistica si salta col motivo', () => {
  assert.deepEqual(toTourismRecord({ name: 'X Travel', domain: '', country: 'IT' }), { skip: 'missing_domain' })
  assert.deepEqual(toTourismRecord({ name: 'X Travel', domain: 'x.it', country: '' }), { skip: 'missing_country' })
  assert.deepEqual(toTourismRecord({ name: 'Studio Rossi', domain: 'rossi.it', country: 'IT', description: 'commercialisti' }), { skip: 'unclassified' })
})

test('il CSV si apre in Excel e non esegue formule', () => {
  const csv = toCsv(['a', 'b'], [['=1+1', 'x;y']])
  assert.ok(csv.startsWith('﻿a;b'))
  assert.match(csv, /'=1\+1;"x;y"/)
})

import { acceptPlan } from '../src/lib/leadocean-plan'

test('dal piano del modello restano solo settori veri e paesi ISO', () => {
  const plan = acceptPlan({ kind: 'companies', industries: ['Bars; Taverns; and Nightclubs', 'Pub inventati', 'restaurants'], keywords: ['pub', 'pub', 'irish pub'], countries: ['it', 'Italia'], cities: [], titles: ['Owner'], explanation: 'ok' })
  assert.deepEqual(plan.industries, ['Bars; Taverns; and Nightclubs', 'Restaurants'])
  assert.deepEqual(plan.keywords, ['pub', 'irish pub'])
  assert.deepEqual(plan.countries, ['IT'])
  assert.deepEqual(plan.titles, [], 'i ruoli valgono solo per le persone')
})

test('un elenco incollato diventa parole chiave, una frase no', async () => {
  const { parseKeywordList, MAX_KEYWORDS } = await import('../src/lib/leadocean-plan')
  const list = parseKeywordList('hamburger\n\nburger\nhamburgeria\nsmash burger\npub\nBBQ\nbbq\n- irish pub')
  assert.deepEqual(list, ['hamburger', 'burger', 'hamburgeria', 'smash burger', 'pub', 'BBQ', 'irish pub'])
  assert.deepEqual(parseKeywordList('pub, birreria, steakhouse'), ['pub', 'birreria', 'steakhouse'])
  assert.equal(parseKeywordList('pub e birrerie in Irlanda'), null)
  assert.equal(parseKeywordList('agenzie viaggi tedesche che vendono l’Italia, con sede a Berlino, con più di dieci dipendenti'), null)
  assert.equal(parseKeywordList(Array.from({ length: 80 }, (_, i) => `parola${i}`).join('\n'))?.length, MAX_KEYWORDS)
})
