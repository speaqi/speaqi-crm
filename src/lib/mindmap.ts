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
  /** Attività del To Do (`tasks` standalone) collegate a questa voce. */
  taskIds: string[]
}

/** Un'attività del To Do come la legge la mappa. */
export type MindTask = {
  id: string
  title: string
  due_date: string | null
  status: string
  area?: string | null
  progress_state?: string | null
}

export const MAX_TASK_LINKS = 20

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
  const nodes: MindNode[] = [{ id: MIND_ROOT_ID, parentId: null, title: 'Le mie attività', note: '', status: 'doing', due: null, color: null, order: 0, taskIds: [] }]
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
        taskIds: [],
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
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
      taskIds: Array.isArray(r.taskIds)
        ? [...new Set(r.taskIds.filter((t): t is string => typeof t === 'string' && UUID_PATTERN.test(t)))].slice(0, MAX_TASK_LINKS)
        : [],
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

/** Giorno AAAA-MM-GG di una scadenza (data o istante), nel fuso di Roma. */
export function dayOf(value: string | null | undefined): string | null {
  if (!value) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(date)
}

export type TodoItem = {
  key: string
  kind: 'node' | 'task'
  id: string
  title: string
  due: string | null
  done: boolean
  /** Voce della mappa a cui appartiene (per un'attività del To Do: la voce che la collega). */
  nodeId: string | null
  bucket: TodoBucket
}

export type TodoBucket = 'overdue' | 'today' | 'week' | 'later' | 'undated' | 'done'

export const TODO_BUCKETS: { key: TodoBucket; label: string }[] = [
  { key: 'overdue', label: 'Scadute' },
  { key: 'today', label: 'Oggi' },
  { key: 'week', label: 'Prossimi 7 giorni' },
  { key: 'later', label: 'Più avanti' },
  { key: 'undated', label: 'Senza scadenza' },
  { key: 'done', label: 'Fatte' },
]

function addDays(day: string, days: number) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export function bucketOf(due: string | null, done: boolean, today: string): TodoBucket {
  if (done) return 'done'
  if (!due) return 'undated'
  if (due < today) return 'overdue'
  if (due === today) return 'today'
  if (due <= addDays(today, 7)) return 'week'
  return 'later'
}

/**
 * Tutte le cose da fare: le voci della mappa che sono un lavoro (senza sotto-voci,
 * o con una scadenza) e le attività del To Do. Con `onlyLinked` restano solo
 * quelle del To Do collegate a una voce. Ordinate per scadenza, senza data in fondo.
 */
export function todoItems(
  nodes: MindNode[],
  tasks: MindTask[],
  today: string,
  options: { onlyLinked?: boolean; includeDone?: boolean } = {},
): TodoItem[] {
  const hasKids = new Set(nodes.map((n) => n.parentId).filter((id): id is string => Boolean(id)))
  const linkedBy = new Map<string, string>()
  for (const n of nodes) for (const taskId of n.taskIds || []) if (!linkedBy.has(taskId)) linkedBy.set(taskId, n.id)

  const items: TodoItem[] = []
  const taskIds = new Set(tasks.map((t) => t.id))
  for (const n of nodes) {
    if (n.id === MIND_ROOT_ID) continue
    if (hasKids.has(n.id) && !n.due) continue
    // Una voce che porta attività del To Do è già rappresentata da loro: niente doppioni.
    if (!hasKids.has(n.id) && n.taskIds.length && n.taskIds.every((id) => taskIds.has(id))) continue
    const done = n.status === 'done'
    items.push({ key: `node:${n.id}`, kind: 'node', id: n.id, title: n.title, due: n.due, done, nodeId: n.id, bucket: bucketOf(n.due, done, today) })
  }
  for (const t of tasks) {
    const nodeId = linkedBy.get(t.id) || null
    if (options.onlyLinked && !nodeId) continue
    const done = t.status === 'done'
    const due = dayOf(t.due_date)
    items.push({ key: `task:${t.id}`, kind: 'task', id: t.id, title: t.title || 'Senza titolo', due, done, nodeId, bucket: bucketOf(due, done, today) })
  }
  return items
    .filter((item) => options.includeDone || !item.done)
    .sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1
      if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1
      if (a.due && !b.due) return -1
      if (!a.due && b.due) return 1
      return a.title.localeCompare(b.title, 'it')
    })
}

/**
 * Sposta una voce (con le sue sotto-voci) sotto un altro genitore, in fondo.
 * null se non si può: radice, genitore che non c'è, dentro se stessa o un suo discendente,
 * o genitore già quello di adesso. Un ramo principale ha un colore; sotto la radice
 * lo prende, scendendo più in basso lo lascia (prende quello del nuovo ramo).
 */
export function moveNode(nodes: MindNode[], id: string, newParentId: string): MindNode[] | null {
  const node = nodes.find((n) => n.id === id)
  if (!node || id === MIND_ROOT_ID || !nodes.some((n) => n.id === newParentId)) return null
  if (node.parentId === newParentId || subtreeIds(nodes, id).has(newParentId)) return null
  const siblings = childrenOf(nodes, newParentId).filter((n) => n.id !== id)
  const order = siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0
  const color = newParentId === MIND_ROOT_ID
    ? node.color || BRANCH_COLORS[siblings.length % BRANCH_COLORS.length]
    : null
  return nodes.map((n) => (n.id === id ? { ...n, parentId: newParentId, order, color } : n))
}

/** Pila di annullamento: istantanee dei nodi, al massimo `limit`. */
export function pushHistory<T>(stack: T[], entry: T, limit = 50): T[] {
  const next = [...stack, entry]
  return next.length > limit ? next.slice(next.length - limit) : next
}

/** La voce della mappa che porta questa attività del To Do, se c'è. */
export function nodeOfTask(nodes: MindNode[], taskId: string): MindNode | null {
  return nodes.find((n) => n.taskIds?.includes(taskId)) || null
}

/** «Speaqi › Guide delle città»: il percorso di una voce, senza la radice. */
export function nodePath(nodes: MindNode[], id: string): string {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const names: string[] = []
  let node = byId.get(id)
  while (node && node.id !== MIND_ROOT_ID) {
    names.unshift(node.title)
    node = node.parentId ? byId.get(node.parentId) : undefined
  }
  return names.join(' › ')
}

/** Le categorie in cui mettere un'attività: progetti e i loro rami (due livelli), nell'ordine della mappa. */
export function categoryOptions(nodes: MindNode[], maxDepth = 2): { id: string; label: string; depth: number }[] {
  const out: { id: string; label: string; depth: number }[] = []
  const walk = (parentId: string, depth: number) => {
    for (const child of childrenOf(nodes, parentId)) {
      // Una voce nata da un'attività è già un lavoro, non una categoria.
      if (child.taskIds.length && !nodes.some((n) => n.parentId === child.id)) continue
      out.push({ id: child.id, label: child.title, depth })
      if (depth < maxDepth) walk(child.id, depth + 1)
    }
  }
  walk(MIND_ROOT_ID, 1)
  return out
}

/**
 * Mette un'attività del To Do nella mappa: una voce nuova sotto `parentId`, col titolo,
 * la scadenza e lo stato dell'attività, collegata a lei. Se è già nella mappa non la raddoppia.
 */
export function attachTask(
  nodes: MindNode[],
  task: MindTask,
  parentId: string,
): { nodes: MindNode[]; nodeId: string } | { error: string; nodeId?: string } {
  if (!nodes.some((n) => n.id === parentId)) return { error: 'Categoria non trovata nella mappa' }
  const existing = nodeOfTask(nodes, task.id)
  if (existing) return { error: `È già nella mappa: ${nodePath(nodes, existing.id)}`, nodeId: existing.id }
  if (nodes.length >= MAX_MIND_NODES) return { error: `La mappa ha già ${MAX_MIND_NODES} voci` }
  const siblings = childrenOf(nodes, parentId)
  const status: MindStatus = task.status === 'done' ? 'done' : task.progress_state === 'in_progress' ? 'doing' : 'todo'
  const node: MindNode = {
    id: newNodeId(),
    parentId,
    title: (task.title || 'Senza titolo').trim().slice(0, MAX_TITLE),
    note: '',
    status,
    due: dayOf(task.due_date),
    color: parentId === MIND_ROOT_ID ? BRANCH_COLORS[siblings.length % BRANCH_COLORS.length] : null,
    order: siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0,
    taskIds: [task.id],
  }
  return { nodes: [...nodes, node], nodeId: node.id }
}

/** Stato mostrato: una voce con attività collegate, tutte fatte, è fatta anche sulla mappa. */
export function effectiveStatus(node: MindNode, taskById: Map<string, MindTask>): MindStatus {
  if (node.status === 'done' || !node.taskIds.length) return node.status
  const linked = node.taskIds.map((id) => taskById.get(id)).filter((t): t is MindTask => Boolean(t))
  return linked.length > 0 && linked.length === node.taskIds.length && linked.every((t) => t.status === 'done') ? 'done' : node.status
}

const AREA_NAMES: Record<string, string> = { speaqi: 'speaqi', twobuttons: 'two buttons' }

/** La categoria da proporre per un'attività: il progetto con lo stesso nome della sua area, se c'è. */
export function suggestedCategory(nodes: MindNode[], area: string | null | undefined): string {
  const name = AREA_NAMES[String(area || '')]
  if (!name) return ''
  const clean = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return childrenOf(nodes, MIND_ROOT_ID).find((n) => clean(n.title) === name)?.id || ''
}
