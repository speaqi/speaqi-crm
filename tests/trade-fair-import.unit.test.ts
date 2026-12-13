import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  buildCatalogIndex,
  classifyExhibitor,
  companyDomain,
  FairDataset,
  FairSourceRow,
  guessCountry,
  legalNameKey,
  matchCatalog,
  mergeAcrossFairs,
  nameKey,
} from '../src/lib/trade-fair-import'

function row(partial: Partial<FairSourceRow> & { name: string }): FairSourceRow {
  return { source_id: null, country_name: null, country_code: null, city: null, website: null, email: null, phone: null, hall: null, stand: null, category: null, description: null, parent: null, source_url: 'https://example.org', ...partial }
}

describe('chiavi di nome e dominio', () => {
  test('nameKey ricalca tourism_name_key e legalNameKey toglie la forma giuridica', () => {
    assert.equal(nameKey('Hôtel Rossi & Figli S.r.l.'), 'hotel rossi figli s r l')
    assert.equal(legalNameKey('Rossi Viaggi S.r.l.'), 'rossi viaggi')
    assert.equal(legalNameKey('Rossi Viaggi'), 'rossi viaggi')
    assert.equal(legalNameKey('Sol Tours GmbH'), 'sol tours')
  })

  test('companyDomain scarta webmail e social, tiene il dominio proprio', () => {
    assert.equal(companyDomain('https://www.3ctravel.it/'), '3ctravel.it')
    assert.equal(companyDomain('gruppi@3ctravel.it'), '3ctravel.it')
    assert.equal(companyDomain('mario@gmail.com'), '')
    assert.equal(companyDomain('https://facebook.com/x'), '')
    assert.equal(companyDomain('non un dominio'), '')
  })
})

describe('paese', () => {
  test('vale quello pubblicato, poi il dominio nazionale, poi lo stand collettivo', () => {
    assert.deepEqual(guessCountry(row({ name: 'A', country_code: 'it' })), { code: 'IT', basis: 'source' })
    assert.deepEqual(guessCountry(row({ name: 'A', country_name: 'Viet Nam' })), { code: 'VN', basis: 'source' })
    assert.deepEqual(guessCountry(row({ name: 'A', website: 'https://www.viajes.es/' })), { code: 'ES', basis: 'domain' })
    assert.deepEqual(guessCountry(row({ name: 'A', email: 'info@tour.com.ar' })), { code: 'AR', basis: 'domain' })
    assert.equal(guessCountry(row({ name: 'A', website: 'https://tour.com' })), null)
    assert.deepEqual(guessCountry(row({ name: 'A', website: 'https://tour.com' }), 'ES'), { code: 'ES', basis: 'parent' })
  })
})

describe('classificazione', () => {
  test('tour operator e DMC sono riconosciuti, i fornitori non diventano operatori', () => {
    assert.equal(classifyExhibitor('A SUD TRAVEL AGENCY T.O.').type, 'travel_agency')
    assert.equal(classifyExhibitor('Kenya Safari Tour Operator Ltd').type, 'tour_operator')
    assert.equal(classifyExhibitor('Napoli Incoming DMC').type, 'dmc')
    assert.equal(classifyExhibitor('Booking Software Systems').type, 'technology')
    assert.equal(classifyExhibitor('Hotel Sole').type, 'accommodation')
    assert.equal(classifyExhibitor('Turismo de Portugal').type, 'dmo')
    assert.equal(classifyExhibitor('Acme', 'Tour Operators').type, 'tour_operator')
    assert.equal(classifyExhibitor('Qualcosa').type, 'other')
  })
})

describe('abbinamento al catalogo', () => {
  const index = buildCatalogIndex([
    { id: 'e1', name: 'Rossi Viaggi S.r.l.', country_code: 'IT', website: 'https://www.rossiviaggi.it', aliases: [] },
    { id: 'e2', name: 'Sole Tours', country_code: 'IT', website: 'https://soletours.it', aliases: [] },
    { id: 'e3', name: 'Sole Tours', country_code: 'ES', website: null, aliases: [] },
  ])

  test('stesso dominio proprio = lo stesso ente', () => {
    assert.deepEqual(matchCatalog({ name: 'Altro nome', website: 'https://rossiviaggi.it/x', email: null, country: 'IT' }, index), { state: 'existing', entityId: 'e1', rule: 'domain' })
  })

  test('nome senza forma giuridica e paese uguali = lo stesso ente', () => {
    const match = matchCatalog({ name: 'ROSSI VIAGGI', website: null, email: null, country: 'IT' }, index)
    assert.equal(match.state, 'existing')
  })

  test('stesso nome ma sito diverso va a rivedere, non si unisce', () => {
    const match = matchCatalog({ name: 'Sole Tours', website: 'https://altro.example.com', email: null, country: 'IT' }, index)
    assert.equal(match.state, 'review')
  })

  test('senza paese basta un nome unico in tutto il catalogo, non un nome ambiguo', () => {
    assert.equal(matchCatalog({ name: 'Rossi Viaggi', website: null, email: null, country: null }, index).state, 'existing')
    assert.equal(matchCatalog({ name: 'Sole Tours', website: null, email: null, country: null }, index).state, 'review')
    assert.equal(matchCatalog({ name: 'Mai vista', website: null, email: null, country: null }, index).state, 'none')
  })
})

describe('unione fra fiere', () => {
  test('la stessa azienda in due fiere e\' un ente con due tag', () => {
    const bit: FairDataset = { fair: 'bit-2027', label: 'BIT', short: 'BIT', source: '', exhibitors: [row({ name: '3C TRAVEL', website: 'https://www.3ctravel.it/', country_code: 'IT' })] }
    const bmt: FairDataset = { fair: 'bmt-2026', label: 'BMT', short: 'BMT', source: '', exhibitors: [row({ name: '3C Travel Tour Operator', website: 'http://3ctravel.it' }), row({ name: 'Solo BMT' })] }
    const merged = mergeAcrossFairs([bit, bmt])
    assert.equal(merged.length, 2)
    const first = merged.find((m) => m.fairs.length === 2)!
    assert.deepEqual(first.fairs.map((f) => f.fair).sort(), ['bit-2027', 'bmt-2026'])
    assert.equal(first.country?.code, 'IT')
    assert.equal(first.type, 'tour_operator')
  })

  test('senza dominio si unisce per nome senza forma giuridica', () => {
    const a: FairDataset = { fair: 'a-1', label: '', short: '', source: '', exhibitors: [row({ name: 'Mare Blu S.r.l.' })] }
    const b: FairDataset = { fair: 'b-1', label: '', short: '', source: '', exhibitors: [row({ name: 'MARE BLU' })] }
    assert.equal(mergeAcrossFairs([a, b])[0].fairs.length, 2)
  })
})

describe('vista «Tutte le fiere»', () => {
  test('una riga per azienda, con i tag di tutte le fiere in cui espone', async () => {
    const { groupExhibitorsAcrossFairs } = await import('../src/lib/trade-fair')
    const base = { name: 'X', status: 'new', score: 10, ttg_priority_score: 10 }
    const rows = [
      { ...base, id: '1', fair: 'bit-2027', slug: 'x', entity_id: 'e1' },
      { ...base, id: '2', fair: 'fitur-2027', slug: 'x-srl', entity_id: 'e1', ttg_priority_score: 40 },
      { ...base, id: '3', fair: 'bmt-2026', slug: 'solo', entity_id: null, name: 'Solo' },
    ] as never[]
    const grouped = groupExhibitorsAcrossFairs(rows)
    assert.equal(grouped.length, 2)
    const x = grouped.find((r) => r.entity_id === 'e1')!
    assert.equal(x.id, '2')
    assert.deepEqual([...(x.fairs || [])].sort(), ['bit-2027', 'fitur-2027'])
  })
})
