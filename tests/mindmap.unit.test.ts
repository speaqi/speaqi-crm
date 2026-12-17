import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { MIND_ROOT_ID, bucketOf, dayOf, isValidDay, moveNode, normalizeMindmap, progressOf, pushHistory, seedMindmap, subtreeIds, todoItems, upcoming } from '../src/lib/mindmap'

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

describe('cose da fare collegate al To Do', () => {
  const T1 = '11111111-1111-4111-8111-111111111111'
  const T2 = '22222222-2222-4222-8222-222222222222'

  test('la validazione tiene solo id di attività validi, senza doppioni', () => {
    const parsed = normalizeMindmap([
      { id: MIND_ROOT_ID, title: 'Centro' },
      { id: 'a', parentId: MIND_ROOT_ID, title: 'A', taskIds: [T1, T1, 'non-un-id', 42, T2] },
      { id: 'b', parentId: MIND_ROOT_ID, title: 'B' },
    ])
    assert.ok(!('error' in parsed))
    assert.deepEqual(parsed.nodes[1].taskIds, [T1, T2])
    assert.deepEqual(parsed.nodes[2].taskIds, [])
  })

  test('elenco: voci di lavoro e attività, per scadenza, con i gruppi', () => {
    const nodes = seedMindmap().map((n) => (n.id === 'fiere-madrid' ? { ...n, taskIds: [T1] } : n))
    const tasks = [
      { id: T1, title: 'Prenotare il volo per Madrid', due_date: '2027-01-05T09:00:00+00:00', status: 'pending' },
      { id: T2, title: 'Rinnovare il dominio', due_date: null, status: 'pending' },
    ]
    const all = todoItems(nodes, tasks, '2027-01-06')
    const flight = all.find((i) => i.id === T1)!
    assert.equal(flight.nodeId, 'fiere-madrid')
    assert.equal(flight.bucket, 'overdue')
    const dated = all.filter((i) => i.due).map((i) => i.due!)
    assert.deepEqual(dated, [...dated].sort(), 'per scadenza, la più vecchia in testa')
    assert.equal(all[0].bucket, 'overdue')
    assert.equal(all[all.length - 1].due, null, 'senza scadenza in fondo')
    assert.ok(!all.some((i) => i.id === 'speaqi'), 'un progetto senza scadenza con sotto-voci non è una cosa da fare')
    assert.ok(all.some((i) => i.id === T2))
    assert.ok(!todoItems(nodes, tasks, '2027-01-06', { onlyLinked: true }).some((i) => i.id === T2))
  })

  test('fatte nascoste se non richieste; giorni nel fuso di Roma', () => {
    const nodes = seedMindmap().map((n) => (n.id === 'sanremo-sito' ? { ...n, status: 'done' as const } : n))
    assert.ok(!todoItems(nodes, [], '2027-01-01').some((i) => i.id === 'sanremo-sito'))
    assert.ok(todoItems(nodes, [], '2027-01-01', { includeDone: true }).some((i) => i.id === 'sanremo-sito' && i.bucket === 'done'))
    assert.equal(dayOf('2027-01-05T23:30:00Z'), '2027-01-06')
    assert.equal(bucketOf('2027-01-08', false, '2027-01-01'), 'week')
    assert.equal(bucketOf('2027-01-09', false, '2027-01-01'), 'later')
  })
})

describe('spostare voci e annullare', () => {
  test('sposta con le sotto-voci, in fondo al nuovo genitore', () => {
    const nodes = seedMindmap()
    const moved = moveNode(nodes, 'speaqi-societa', 'assumanoidi')!
    assert.equal(moved.find((n) => n.id === 'speaqi-societa')!.parentId, 'assumanoidi')
    assert.equal(moved.find((n) => n.id === 'speaqi-societa-commercialista')!.parentId, 'speaqi-societa')
    const kids = moved.filter((n) => n.parentId === 'assumanoidi')
    assert.equal(kids.sort((a, b) => a.order - b.order).at(-1)!.id, 'speaqi-societa')
    assert.equal(moved.find((n) => n.id === 'speaqi-societa')!.color, null)
  })

  test('rifiuta radice, cicli, genitore uguale o inesistente', () => {
    const nodes = seedMindmap()
    assert.equal(moveNode(nodes, MIND_ROOT_ID, 'speaqi'), null)
    assert.equal(moveNode(nodes, 'speaqi', 'speaqi-guide'), null)
    assert.equal(moveNode(nodes, 'speaqi', 'speaqi'), null)
    assert.equal(moveNode(nodes, 'speaqi-guide', 'speaqi'), null)
    assert.equal(moveNode(nodes, 'speaqi-guide', 'non-esiste'), null)
  })

  test('portata sotto la radice diventa un progetto con un colore', () => {
    const moved = moveNode(seedMindmap(), 'fiere-madrid', MIND_ROOT_ID)!
    assert.match(moved.find((n) => n.id === 'fiere-madrid')!.color || '', /^#[0-9a-f]{6}$/i)
  })

  test('la pila tiene solo le ultime istantanee', () => {
    let stack: number[] = []
    for (let i = 0; i < 60; i++) stack = pushHistory(stack, i, 50)
    assert.equal(stack.length, 50)
    assert.equal(stack[0], 10)
  })
})
