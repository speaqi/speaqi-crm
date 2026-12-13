/**
 * Mappa mentale del titolare (/mindmap): i progetti in corso come un albero,
 * con stato e scadenza per ogni voce. Puro e testato: lo usano pagina e API.
 *
 * Si salva come un documento solo per proprietario (tabella `mind_maps`,
 * colonna `nodes`), con `version` per non sovrascrivere una modifica fatta
 * da un'altra scheda aperta.
 */

export type MindStatus = 'todo' | 'doing' | 'done'

export type MindNode = {
  id: string
  parentId: string | null
  title: string
  note: string
  status: MindStatus
  /** Giorno di scadenza AAAA-MM-GG, o null. */
  due: string | null
  /** Colore del ramo (solo sui figli della radice). */
  color: string | null
  /** Ordine fra fratelli. */
  order: number
}

export const MIND_STATUSES: { value: MindStatus; label: string }[] = [
  { value: 'todo', label: 'Da fare' },
  { value: 'doing', label: 'In corso' },
  { value: 'done', label: 'Fatto' },
]

export const MIND_ROOT_ID = 'root'
export const MAX_MIND_NODES = 400
export const MAX_TITLE = 120
export const MAX_NOTE = 2000
export const BRANCH_COLORS = ['#4f6ef7', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#0ea5e9', '#ec4899', '#64748b']

type Seed = { id: string; title: string; note?: string; due?: string; status?: MindStatus; children?: Seed[] }

/** I progetti di partenza (13/12/2026). Le date delle fiere sono da confermare. */
const SEED_TREE: Seed[] = [
  {
    id: 'speaqi', title: 'Speaqi', status: 'doing',
    children: [
      {
        id: 'speaqi-guide', title: 'Guide delle città', status: 'doing',
        children: [
          { id: 'speaqi-guide-online', title: 'Portare online le città in lavorazione', due: '2027-01-15' },
          { id: 'speaqi-guide-distribuzione', title: 'Accordi con i partner di distribuzione', due: '2027-01-31' },
        ],
      },
      {
        id: 'speaqi-business', title: 'Modello di business', status: 'doing',
        children: [
          { id: 'speaqi-business-prezzi', title: 'Prezzi e commissioni partner', due: '2026-12-31' },
          { id: 'speaqi-business-pitch', title: 'Pitch deck investitori', due: '2027-01-20' },
        ],
      },
      {
        id: 'speaqi-societa', title: 'Creazione società',
        children: [
          { id: 'speaqi-societa-commercialista', title: 'Incontro con il commercialista', due: '2026-12-22' },
          { id: 'speaqi-societa-costituzione', title: 'Costituzione e statuto', due: '2027-01-31' },
        ],
      },
    ],
  },
  {
    id: 'assumanoidi', title: 'Assumanoidi',
    children: [
      { id: 'assumanoidi-sito', title: 'Aggiornamento sito', due: '2027-01-10' },
      { id: 'assumanoidi-humanoide', title: 'humanoideonline', due: '2027-01-24' },
    ],
  },
  {
    id: 'twobuttons', title: 'Two Buttons',
    children: [
      { id: 'twobuttons-siti', title: 'Creazione siti web', status: 'doing' },
      { id: 'twobuttons-social', title: 'Programmazione social', note: 'Piano editoriale mensile', due: '2026-12-20' },
    ],
  },
  {
    id: 'fiere', title: 'Fiere', note: 'Date indicative: confermarle sul sito di ogni fiera.',
    children: [
      { id: 'fiere-madrid', title: 'Gennaio · Madrid (FITUR)', due: '2027-01-20', note: 'Preparare materiali e appuntamenti entro il 10 gennaio.' },
      { id: 'fiere-milano', title: 'Febbraio · Milano (BIT)', due: '2027-02-09' },
      { id: 'fiere-berlino', title: 'Marzo · Berlino (ITB)', due: '2027-03-02' },
      { id: 'fiere-napoli', title: 'Marzo · Napoli (BMT)', due: '2027-03-19' },
    ],
  },
  {
    id: 'carbone', title: 'Luigi Carbone',
    children: [
      { id: 'carbone-socialhub', title: 'Social Hub', due: '2027-01-15' },
    ],
  },
  {
    id: 'sanremo', title: 'guidasanremo.it',
    children: [
      { id: 'sanremo-sito', title: 'Sito e contenuti', due: '2027-01-31', note: 'Festival di Sanremo a febbraio: essere pronti prima.' },
    ],
  },
]

export function seedMindmap(): MindNode[] {
  const nodes: MindNode[] = [{ id: MIND_ROOT_ID, parentId: null, title: 'Le mie attività', note: '', status: 'doing', due: null, color: null, order: 0 }]
  const walk = (list: Seed[], parentId: string, depth: number) => {
    list.forEach((seed, index) => {
      nodes.push({
        id: seed.id,
        parentId,
        title: seed.title,
        note: seed.note || '',
        status: seed.status || 'todo',
        due: seed.due || null,
        color: depth === 1 ? BRANCH_COLORS[index % BRANCH_COLORS.length] : null,
        order: index,
      })
      if (seed.children) walk(seed.children, seed.id, depth + 1)
    })
  }
  walk(SEED_TREE, MIND_ROOT_ID, 1)
  return nodes
}

/** Un giorno vero (il 31 febbraio no). */
export function isValidDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

const ID_PATTERN = /^[a-z0-9-]{1,64}$/i
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i

/**
 * Valida un documento arrivato dal browser. Tiene solo i nodi raggiungibili
 * dalla radice: un nodo con un genitore che non esiste (o in un ciclo) si toglie.
 */
export function normalizeMindmap(input: unknown): { nodes: MindNode[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'Mappa non valida' }
  if (input.length > MAX_MIND_NODES) return { error: `Al massimo ${MAX_MIND_NODES} voci` }
  const byId = new Map<string, MindNode>()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const id = String(r.id ?? '')
    if (!ID_PATTERN.test(id) || byId.has(id)) continue
    const title = String(r.title ?? '').trim().slice(0, MAX_TITLE)
    if (!title) continue
    const status = MIND_STATUSES.some((s) => s.value === r.status) ? (r.status as MindStatus) : 'todo'
    byId.set(id, {
      id,
      parentId: id === MIND_ROOT_ID ? null : typeof r.parentId === 'string' ? r.parentId : null,
      title,
      note: String(r.note ?? '').slice(0, MAX_NOTE),
      status,
      due: isValidDay(r.due) ? r.due : null,
      color: typeof r.color === 'string' && COLOR_PATTERN.test(r.color) ? r.color : null,
      order: Number.isFinite(Number(r.order)) ? Number(r.order) : 0,
    })
  }
  if (!byId.has(MIND_ROOT_ID)) return { error: 'Manca la voce centrale' }

  const children = new Map<string, MindNode[]>()
  for (const node of byId.values()) {
    if (!node.parentId) continue
    const list = children.get(node.parentId) || []
    list.push(node)
    children.set(node.parentId, list)
  }
  const kept: MindNode[] = []
  const visit = (id: string) => {
    const node = byId.get(id)!
    kept.push(node)
    for (const child of (children.get(id) || []).sort((a, b) => a.order - b.order)) visit(child.id)
  }
  visit(MIND_ROOT_ID)
  return { nodes: kept }
}

export function childrenOf(nodes: MindNode[], parentId: string): MindNode[] {
  return nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order)
}

/** Il nodo e tutti i suoi discendenti. */
export function subtreeIds(nodes: MindNode[], id: string): Set<string> {
  const ids = new Set<string>([id])
  let grew = true
  while (grew) {
    grew = false
    for (const n of nodes) if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) { ids.add(n.id); grew = true }
  }
  return ids
}

/** Colore del ramo: quello del figlio della radice da cui discende. */
export function branchColor(nodes: MindNode[], id: string): string {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  let node = byId.get(id)
  while (node && node.parentId && node.parentId !== MIND_ROOT_ID) node = byId.get(node.parentId)
  return node?.color || '#4f6ef7'
}

/** Avanzamento di un ramo: voci finali fatte sul totale delle voci finali. */
export function progressOf(nodes: MindNode[], id: string): { done: number; total: number } {
  const ids = subtreeIds(nodes, id)
  const leaves = nodes.filter((n) => ids.has(n.id) && n.id !== id && !nodes.some((c) => c.parentId === n.id))
  return { done: leaves.filter((n) => n.status === 'done').length, total: leaves.length }
}

/** Scadenze non fatte, dalla più vicina; `today` AAAA-MM-GG. */
export function upcoming(nodes: MindNode[], today: string, limit = 12) {
  return nodes
    .filter((n) => n.due && n.status !== 'done')
    .sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : 0))
    .slice(0, limit)
    .map((n) => ({ node: n, overdue: n.due! < today }))
}

export function newNodeId(): string {
  return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}
