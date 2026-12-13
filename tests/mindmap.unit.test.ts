import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { MIND_ROOT_ID, isValidDay, normalizeMindmap, progressOf, seedMindmap, subtreeIds, upcoming } from '../src/lib/mindmap'

describe('mappa di partenza', () => {
  test('ha i sei progetti sotto la voce centrale, con id unici', () => {
    const nodes = seedMindmap()
    assert.equal(new Set(nodes.map((n) => n.id)).size, nodes.length)
    const top = nodes.filter((n) => n.parentId === MIND_ROOT_ID).map((n) => n.title)
    assert.deepEqual(top, ['Speaqi', 'Assumanoidi', 'Two Buttons', 'Fiere', 'Luigi Carbone', 'guidasanremo.it'])
    const fiere = nodes.filter((n) => n.parentId === 'fiere').map((n) => n.title).join(' ')
    for (const city of ['Madrid', 'Milano', 'Napoli', 'Berlino']) assert.match(fiere, new RegExp(city))
    for (const n of nodes) if (n.due) assert.ok(isValidDay(n.due), n.id)
  })

  test('passa la propria validazione senza perdere voci', () => {
    const nodes = seedMindmap()
    const parsed = normalizeMindmap(nodes)
    assert.ok(!('error' in parsed))
    assert.equal(parsed.nodes.length, nodes.length)
  })
})

describe('validazione', () => {
  test('toglie i nodi orfani, i doppioni e i titoli vuoti', () => {
    const parsed = normalizeMindmap([
      { id: MIND_ROOT_ID, title: 'Centro' },
      { id: 'a', parentId: MIND_ROOT_ID, title: 'A', due: '2027-02-31', status: 'boh' },
      { id: 'a', parentId: MIND_ROOT_ID, title: 'Doppione' },
      { id: 'b', parentId: 'manca', title: 'Orfano' },
      { id: 'c', parentId: 'a', title: '   ' },
      { id: 'x', parentId: 'y', title: 'Ciclo' },
      { id: 'y', parentId: 'x', title: 'Ciclo' },
    ])
    assert.ok(!('error' in parsed))
    assert.deepEqual(parsed.nodes.map((n) => n.id), [MIND_ROOT_ID, 'a'])
    assert.equal(parsed.nodes[1].due, null)
    assert.equal(parsed.nodes[1].status, 'todo')
  })

  test('senza voce centrale rifiuta', () => {
    assert.ok('error' in normalizeMindmap([{ id: 'a', title: 'A' }]))
    assert.ok('error' in normalizeMindmap('no'))
  })
})

test('scadenze, avanzamento e sotto-albero', () => {
  const nodes = seedMindmap().map((n) => (n.id === 'fiere-madrid' ? { ...n, status: 'done' as const } : n))
  const list = upcoming(nodes, '2027-01-25')
  assert.ok(!list.some((d) => d.node.id === 'fiere-madrid'))
  assert.ok(list[0].overdue)
  assert.deepEqual(progressOf(nodes, 'fiere'), { done: 1, total: 4 })
  assert.equal(subtreeIds(nodes, 'speaqi').size, 10)
})
