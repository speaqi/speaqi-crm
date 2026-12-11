import assert from 'node:assert/strict'
import test from 'node:test'
import { contactsFromExportCsv, deobfuscateEmails, emailCsv, parseCsv, peopleFiltersFromCompanies, pickSiteEmail } from '../src/lib/leadocean-emails'
import { findSiteEmail } from '../src/lib/server/site-email'

test('i filtri delle aziende diventano filtri delle persone che ci lavorano', () => {
  const out = peopleFiltersFromCompanies({ keywords: ['pub', 'birreria'], hqCountry: ['IT'], excludeIndustry: ['Construction'], hqCity: ['Roma'] })
  assert.deepEqual(out.companyKeywords, ['pub', 'birreria'])
  assert.deepEqual(out.hqCountry, ['IT'])
  assert.deepEqual(out.excludeIndustry, ['Construction'])
  assert.deepEqual(out.hqCity, ['Roma'])
  assert.equal(out.maxPerCompany, 1)
  assert.deepEqual(out.emailStatus, ['verified', 'catch_all_valid', 'catch_all'])
  assert.equal('keywords' in out, false)
})

test('il CSV di LeadOcean dà una persona con email per dominio, solo indirizzi buoni', () => {
  const csv = [
    'person_id,profile_full_name,current_company_domain,current_job_title,email_1_address,email_1_status',
    '1,Mario Rossi,www.pubroma.it,"Titolare, socio",mario@pubroma.it,verified',
    '2,Anna Bianchi,pubroma.it,Manager,anna@pubroma.it,verified',
    '3,Luca Verdi,burger.it,Owner,luca@burger.it,risky',
    '4,Sara Neri,facebook.com,Owner,sara@gmail.com,verified',
  ].join('\n')
  const map = contactsFromExportCsv(csv)
  assert.deepEqual([...map.keys()], ['pubroma.it'])
  assert.deepEqual(map.get('pubroma.it'), { name: 'Mario Rossi', title: 'Titolare, socio', email: 'mario@pubroma.it', status: 'verified' })
  assert.equal(parseCsv('a;b\r\n"x;y";"z ""q"""\r\n')[1].join('|'), 'x;y|z "q"')
})

test('sul sito si tiene la casella d\'ufficio del dominio, non quella dell\'agenzia web', () => {
  const site = 'https://www.ilpub.it'
  assert.equal(pickSiteEmail(site, ['Sito by webagency: hello@webagency.it', 'Scrivici: mario.rossi@ilpub.it o INFO@ilpub.it.']), 'info@ilpub.it')
  assert.equal(pickSiteEmail(site, ['ordini: noreply@ilpub.it, pec: ilpub@pec.ilpub.it']), null)
  assert.equal(pickSiteEmail(site, ['logo@2x.ilpub.it.png']), null)
  assert.equal(pickSiteEmail(site, ['prenota: prenotazioni [at] ilpub [dot] it']), 'prenotazioni@ilpub.it')
  assert.equal(deobfuscateEmails('info (at) pub.it'), 'info@pub.it')
})

test('il CSV finale dice da dove viene l\'email', () => {
  const companies = [{ name: 'Pub Roma', domain: 'pubroma.it' }, { name: 'Burger', domain: 'burger.it' }, { name: 'Senza', domain: 'senza.it' }, { name: 'Nessuno' }]
  const csv = emailCsv(companies, new Map([['pubroma.it', { name: 'Mario', title: 'Titolare', email: 'mario@pubroma.it', status: 'verified' }]]),
    new Map([['burger.it', { email: 'info@burger.it' }], ['senza.it', { email: null, error: 'risponde 404' }]]))
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n')
  assert.match(lines[0], /;email;fonte_email;contatto;ruolo_contatto;stato_email$/)
  assert.match(lines[1], /;mario@pubroma\.it;LeadOcean \(persona\);Mario;Titolare;verified$/)
  assert.match(lines[2], /;info@burger\.it;sito;;;$/)
  assert.match(lines[3], /;;sito non letto: risponde 404;;;$/)
  assert.match(lines[4], /;;nessun sito;;;$/)
})

test('il sito si legge: home, poi la pagina contatti, anche dai link mailto', async () => {
  const pages: Record<string, string> = {
    'https://ilpub.it/': '<html><body><a href="/contatti">Contatti</a><p>Benvenuti</p></body></html>',
    'https://ilpub.it/contatti': '<html><body><a href="mailto:info%40ilpub.it?subject=ciao">Scrivici</a></body></html>',
  }
  const fetcher = async (url: string) => {
    const key = url.endsWith('/') || url.includes('/contatti') ? url : `${url}/`
    const html = pages[key]
    return html ? { status: 200, text: html, bytes: html.length, headers: {} } : { status: 404, text: '', bytes: 0, headers: {} }
  }
  assert.deepEqual(await findSiteEmail('ilpub.it', fetcher), { email: 'info@ilpub.it' })
  const down = await findSiteEmail('giu.it', async () => { throw new Error('The operation was aborted due to timeout') })
  assert.deepEqual(down, { email: null, error: 'troppo lento' })
})
