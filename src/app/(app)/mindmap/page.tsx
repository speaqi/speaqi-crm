'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import Link from 'next/link'
import { useCRMContext } from '@/components/layout/CRMContext'
import { apiFetch } from '@/lib/api'
import { TODO_AREAS } from '@/lib/todo'
import {
  BRANCH_COLORS,
  MAX_MIND_NODES,
  MAX_TASK_LINKS,
  MIND_ROOT_ID,
  MIND_STATUSES,
  TODO_BUCKETS,
  branchColor,
  attachTask,
  categoryOptions,
  childrenOf,
  dayOf,
  effectiveStatus,
  nodeOfTask,
  suggestedCategory,
  moveNode,
  pushHistory,
  newNodeId,
  progressOf,
  subtreeIds,
  todoItems,
  type MindNode,
  type MindStatus,
  type MindTask,
  type TodoItem,
} from '@/lib/mindmap'
import styles from './mindmap.module.css'

const NODE_W = 236
const ROOT_W = 220
const GAP_X = 64
const ROW_H = 60
const PAD = 40
const LOCAL_KEY = 'speaqi.mindmap.local'
const COLLAPSED_KEY = 'speaqi.mindmap.collapsed'

type Placed = { node: MindNode; x: number; y: number; w: number; side: 1 | -1 }

function romeToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date())
}

function formatDay(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** Albero a due lati: metà dei rami a destra, metà a sinistra, come una mappa mentale. */
function layout(nodes: MindNode[], collapsed: Set<string>) {
  const kids = (id: string) => (collapsed.has(id) ? [] : childrenOf(nodes, id))
  const rows = new Map<string, number>()
  const measure = (id: string): number => {
    const list = kids(id)
    const value = list.length ? list.reduce((sum, child) => sum + measure(child.id), 0) : 1
    rows.set(id, value)
    return value
  }
  const placed: Placed[] = []
  const place = (node: MindNode, depth: number, side: 1 | -1, top: number) => {
    const span = rows.get(node.id) || 1
    const x = side * (ROOT_W / 2 + GAP_X + (depth - 1) * (NODE_W + GAP_X)) + (side === 1 ? 0 : -NODE_W)
    placed.push({ node, x, y: top + (span * ROW_H) / 2, w: NODE_W, side })
    let cursor = top
    for (const child of kids(node.id)) {
      place(child, depth + 1, side, cursor)
      cursor += (rows.get(child.id) || 1) * ROW_H
    }
  }

  const root = nodes.find((n) => n.id === MIND_ROOT_ID)!
  const top = childrenOf(nodes, MIND_ROOT_ID)
  for (const child of top) measure(child.id)
  const half = Math.ceil(top.length / 2)
  const right = top.slice(0, half)
  const left = top.slice(half)
  const sideHeight = (list: MindNode[]) => list.reduce((sum, n) => sum + (rows.get(n.id) || 1), 0) * ROW_H
  const height = Math.max(sideHeight(right), sideHeight(left), ROW_H)
  let cursor = (height - sideHeight(right)) / 2
  for (const child of collapsed.has(MIND_ROOT_ID) ? [] : right) { place(child, 1, 1, cursor); cursor += (rows.get(child.id) || 1) * ROW_H }
  cursor = (height - sideHeight(left)) / 2
  for (const child of collapsed.has(MIND_ROOT_ID) ? [] : left) { place(child, 1, -1, cursor); cursor += (rows.get(child.id) || 1) * ROW_H }
  placed.push({ node: root, x: -ROOT_W / 2, y: height / 2, w: ROOT_W, side: 1 })

  const minX = Math.min(...placed.map((p) => p.x))
  const maxX = Math.max(...placed.map((p) => p.x + p.w))
  for (const p of placed) { p.x += PAD - minX; p.y += PAD }
  return { placed, width: maxX - minX + PAD * 2, height: height + PAD * 2 }
}

type View = { x: number; y: number; k: number }
const MIN_K = 0.25
const MAX_K = 2.5
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k))

export default function MindMapPage() {
  const { isAdmin, showToast } = useCRMContext()
  const [nodes, setNodes] = useState<MindNode[]>([])
  const [version, setVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'pending' | 'saving' | 'saved' | 'error'>('idle')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 })
  const [mode, setMode] = useState<'map' | 'list'>('map')
  const [tasks, setTasks] = useState<MindTask[]>([])
  const [tasksError, setTasksError] = useState('')
  const [listScope, setListScope] = useState<'all' | 'linked'>('all')
  const [showDone, setShowDone] = useState(false)
  const [linkChoice, setLinkChoice] = useState('')
  const [panning, setPanning] = useState(false)
  const [dayFilter, setDayFilter] = useState<'unplaced' | 'all'>('unplaced')
  const [dayChoice, setDayChoice] = useState<Record<string, string>>({})
  const [taskDropOver, setTaskDropOver] = useState<string | null>(null)
  const [editingId, setEditingState] = useState<string | null>(null)
  // La ref dice subito chi si sta rinominando: il blur arriva dopo l'Invio e non deve chiudere la voce nuova.
  const editingRef = useRef<string | null>(null)
  const setEditingId = (id: string | null) => { editingRef.current = id; setEditingState(id) }
  const [historySize, setHistorySize] = useState({ past: 0, future: 0 })
  const [nodeDrag, setNodeDrag] = useState<{ id: string; x: number; y: number; over: string | null } | null>(null)
  const [today] = useState(romeToday)
  const versionRef = useRef(0)
  const dirtyRef = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savingRef = useRef(false)
  const nodesRef = useRef<MindNode[]>([])
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<View>(view)
  const fittedRef = useRef(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const dragRef = useRef<{ moved: boolean; startX: number; startY: number; pinch: number | null } | null>(null)
  const nodeDragRef = useRef<{ id: string; startX: number; startY: number; moved: boolean; over: string | null } | null>(null)
  const historyRef = useRef<{ past: MindNode[][]; future: MindNode[][]; lastKey: string | null; lastAt: number }>({ past: [], future: [], lastKey: null, lastAt: 0 })
  const selectedRef = useRef<string | null>(null)

  useEffect(() => { viewRef.current = view }, [view])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setConflict(false)
    try {
      const data = await apiFetch<{ nodes: MindNode[]; version: number; unavailable?: boolean }>('/api/mindmap')
      let list = data.nodes
      if (data.unavailable) {
        // Senza tabella la mappa resta su questo browser finché non si applica la migration.
        try {
          const local = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null')
          if (Array.isArray(local) && local.some((n) => n?.id === MIND_ROOT_ID)) {
            list = local.map((n) => ({ ...n, taskIds: Array.isArray(n.taskIds) ? n.taskIds : [] }))
          }
        } catch { /* copia locale illeggibile: si riparte dalla mappa di partenza */ }
      }
      setNodes(list)
      historyRef.current = { past: [], future: [], lastKey: null, lastAt: 0 }
      setHistorySize({ past: 0, future: 0 })
      nodesRef.current = list
      setVersion(data.version)
      versionRef.current = data.version
      setUnavailable(Boolean(data.unavailable))
      dirtyRef.current = false
      setSaveState('idle')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossibile caricare la mappa')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadTasks = useCallback(async () => {
    setTasksError('')
    try {
      const [open, done] = await Promise.all([
        apiFetch<{ tasks: MindTask[] }>('/api/tasks/standalone?status=pending'),
        apiFetch<{ tasks: MindTask[] }>('/api/tasks/standalone?status=done'),
      ])
      setTasks([...(open.tasks || []), ...(done.tasks || [])])
    } catch (loadError) {
      setTasksError(loadError instanceof Error ? loadError.message : 'Impossibile leggere il To Do')
    }
  }, [])

  useEffect(() => { void load(); void loadTasks() }, [load, loadTasks])

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]')
      if (Array.isArray(saved)) setCollapsed(new Set(saved.filter((v) => typeof v === 'string')))
    } catch { /* preferenza illeggibile */ }
  }, [])

  const save = useCallback(async () => {
    if (savingRef.current) { saveTimer.current = setTimeout(() => void save(), 400); return }
    if (!dirtyRef.current) return
    dirtyRef.current = false
    const snapshot = nodesRef.current
    if (unavailable) {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(snapshot))
      setSaveState('saved')
      return
    }
    savingRef.current = true
    setSaveState('saving')
    try {
      const response = await fetchWithVersion(snapshot, versionRef.current)
      versionRef.current = response.version
      setVersion(response.version)
      setSaveState(dirtyRef.current ? 'pending' : 'saved')
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Salvataggio non riuscito'
      if (/modificata altrove/.test(message)) setConflict(true)
      else dirtyRef.current = true
      setSaveState('error')
      showToast(message)
    } finally {
      savingRef.current = false
    }
  }, [unavailable, showToast])

  // `coalesce`: più modifiche dello stesso campo di seguito (scrivere un titolo) sono un passo solo da annullare.
  const commit = useCallback((next: MindNode[], options: { history?: boolean; coalesce?: string } = {}) => {
    if (options.history !== false) {
      const h = historyRef.current
      const now = Date.now()
      const same = Boolean(options.coalesce) && h.lastKey === options.coalesce && now - h.lastAt < 1500
      if (!same) h.past = pushHistory(h.past, nodesRef.current)
      h.future = []
      h.lastKey = options.coalesce || null
      h.lastAt = now
      setHistorySize({ past: h.past.length, future: 0 })
    }
    nodesRef.current = next
    setNodes(next)
    dirtyRef.current = true
    setSaveState('pending')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => void save(), 700)
  }, [save])

  // Uscendo con modifiche non salvate, il browser chiede conferma.
  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => { if (dirtyRef.current) event.preventDefault() }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [])

  const toggleCollapsed = (id: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]))
      return next
    })
  }

  const update = (id: string, patch: Partial<MindNode>) => {
    const typing = 'title' in patch || 'note' in patch
    commit(nodesRef.current.map((n) => (n.id === id ? { ...n, ...patch } : n)), {
      coalesce: typing ? `${id}:${Object.keys(patch).join(',')}` : undefined,
    })
  }

  const restore = (direction: 'undo' | 'redo') => {
    const h = historyRef.current
    const source = direction === 'undo' ? h.past : h.future
    const target = source.pop()
    if (!target) return
    if (direction === 'undo') h.future.push(nodesRef.current)
    else h.past = pushHistory(h.past, nodesRef.current)
    h.lastKey = null
    setHistorySize({ past: h.past.length, future: h.future.length })
    setEditingId(null)
    if (selectedRef.current && !target.some((n) => n.id === selectedRef.current)) setSelectedId(null)
    commit(target, { history: false })
  }
  const undo = () => restore('undo')
  const redo = () => restore('redo')

  // `afterId`: la voce nuova va subito dopo quella sorella (Invio), altrimenti in fondo.
  const addChild = (parentId: string, afterId?: string) => {
    let current = nodesRef.current
    if (current.length >= MAX_MIND_NODES) { showToast(`Al massimo ${MAX_MIND_NODES} voci`); return }
    const siblings = childrenOf(current, parentId)
    let order = siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0
    if (afterId && siblings.some((s) => s.id === afterId)) {
      const index = siblings.findIndex((s) => s.id === afterId)
      const renumber = new Map(siblings.map((s, i) => [s.id, i <= index ? i : i + 1]))
      current = current.map((n) => (renumber.has(n.id) ? { ...n, order: renumber.get(n.id)! } : n))
      order = index + 1
    }
    const node: MindNode = {
      id: newNodeId(),
      parentId,
      title: parentId === MIND_ROOT_ID ? 'Nuovo progetto' : 'Nuova attività',
      note: '',
      status: 'todo',
      due: null,
      color: parentId === MIND_ROOT_ID ? BRANCH_COLORS[siblings.length % BRANCH_COLORS.length] : null,
      order,
      taskIds: [],
    }
    if (collapsed.has(parentId)) toggleCollapsed(parentId)
    commit([...current, node])
    setSelectedId(node.id)
    // Si scrive subito il nome, direttamente sulla mappa.
    setEditingId(node.id)
  }

  const finishEdit = (id: string, value: string, then?: 'child') => {
    const title = value.trim().slice(0, 120) || 'Senza titolo'
    const node = nodesRef.current.find((n) => n.id === id)
    if (node && node.title !== title) update(id, { title })
    setEditingId(null)
    if (then === 'child') addChild(id)
  }

  const reparent = (id: string, parentId: string) => {
    const next = moveNode(nodesRef.current, id, parentId)
    if (!next) return
    if (collapsed.has(parentId)) toggleCollapsed(parentId)
    commit(next)
    setSelectedId(id)
    const parent = next.find((n) => n.id === parentId)
    showToast(`Spostata sotto «${parent?.title}» · Ctrl+Z per annullare`)
  }

  const remove = (id: string) => {
    if (id === MIND_ROOT_ID) return
    const ids = subtreeIds(nodesRef.current, id)
    const node = nodesRef.current.find((n) => n.id === id)
    // Con le sotto-voci si chiede; una voce sola si toglie subito (c'è Ctrl+Z).
    if (ids.size > 1 && !window.confirm(`Eliminare «${node?.title}» e le sue ${ids.size - 1} sotto-voci? Le attività del To Do collegate restano nel To Do.`)) return
    commit(nodesRef.current.filter((n) => !ids.has(n.id)))
    setSelectedId(node?.parentId || null)
  }

  const move = (id: string, delta: -1 | 1) => {
    const node = nodesRef.current.find((n) => n.id === id)
    if (!node?.parentId) return
    const siblings = childrenOf(nodesRef.current, node.parentId)
    const index = siblings.findIndex((s) => s.id === id)
    const other = siblings[index + delta]
    if (!other) return
    commit(nodesRef.current.map((n) => (n.id === id ? { ...n, order: other.order } : n.id === other.id ? { ...n, order: node.order } : n)))
  }

  // --- To Do -------------------------------------------------------------
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])

  const linkTask = (nodeId: string, taskId: string) => {
    const node = nodesRef.current.find((n) => n.id === nodeId)
    if (!node || node.taskIds.includes(taskId)) return
    if (node.taskIds.length >= MAX_TASK_LINKS) { showToast(`Al massimo ${MAX_TASK_LINKS} attività per voce`); return }
    update(nodeId, { taskIds: [...node.taskIds, taskId] })
  }

  const unlinkTask = (nodeId: string, taskId: string) => {
    const node = nodesRef.current.find((n) => n.id === nodeId)
    if (node) update(nodeId, { taskIds: node.taskIds.filter((id) => id !== taskId) })
  }

  const createTaskFor = async (node: MindNode) => {
    try {
      const path = pathOf(node.id)
      const data = await apiFetch<{ task: MindTask }>('/api/tasks/standalone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: node.title,
          due_date: node.due,
          area: 'speaqi',
          note: `Dalla mappa mentale${path ? `: ${path}` : ''}`,
        }),
      })
      setTasks((current) => [...current, data.task])
      linkTask(node.id, data.task.id)
      showToast('Attività creata nel To Do e collegata')
    } catch (createError) {
      showToast(createError instanceof Error ? createError.message : 'Attività non creata')
    }
  }

  const toggleTaskDone = async (task: MindTask) => {
    const next = task.status === 'done' ? 'pending' : 'done'
    setTasks((current) => current.map((t) => (t.id === task.id ? { ...t, status: next } : t)))
    try {
      await apiFetch('/api/tasks/standalone', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: task.id, status: next }),
      })
    } catch (patchError) {
      setTasks((current) => current.map((t) => (t.id === task.id ? { ...t, status: task.status } : t)))
      showToast(patchError instanceof Error ? patchError.message : 'Attività non aggiornata')
    }
  }

  // --- Disposizione, pan e zoom ------------------------------------------
  const { placed, width, height } = useMemo(
    () => (nodes.length ? layout(nodes, collapsed) : { placed: [], width: 0, height: 0 }),
    [nodes, collapsed],
  )
  const placedById = useMemo(() => new Map(placed.map((p) => [p.node.id, p])), [placed])
  const placedRoot = useRef<Placed | undefined>(undefined)
  placedRoot.current = placedById.get(MIND_ROOT_ID)

  const fit = useCallback(() => {
    const wrap = wrapRef.current
    if (!wrap || !width) return
    // Tutta la mappa se ci sta leggibile; altrimenti si parte dalla voce centrale a una misura leggibile.
    const k = clampK(Math.max(0.6, Math.min(1.1, (wrap.clientWidth - 40) / width, (wrap.clientHeight - 40) / height)))
    const root = placedRoot.current
    const cx = root ? root.x + root.w / 2 : width / 2
    const cy = root ? root.y : height / 2
    setView({ k, x: wrap.clientWidth / 2 - cx * k, y: wrap.clientHeight / 2 - cy * k })
  }, [width, height])

  useEffect(() => {
    if (fittedRef.current || !placed.length || mode !== 'map') return
    fittedRef.current = true
    fit()
    // /mindmap?voce=<id> (dal To Do): si apre su quella voce.
    const voce = new URLSearchParams(window.location.search).get('voce')
    if (voce && placedById.has(voce)) {
      setSelectedId(voce)
      setTimeout(() => focusNode(voce), 30)
    }
  }, [placed, fit, mode])

  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const wrap = wrapRef.current
    if (!wrap) return
    const rect = wrap.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    setView((v) => {
      const k = clampK(v.k * factor)
      const ratio = k / v.k
      return { k, x: px - (px - v.x) * ratio, y: py - (py - v.y) * ratio }
    })
  }, [])

  const zoomCenter = (factor: number) => {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (rect) zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
  }

  // La rotella zooma attorno al puntatore (listener non passivo: deve fermare lo scroll della pagina).
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      zoomAt(event.clientX, event.clientY, Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.0015)))
    }
    wrap.addEventListener('wheel', onWheel, { passive: false })
    return () => wrap.removeEventListener('wheel', onWheel)
  }, [zoomAt, mode, loading])

  const focusNode = (id: string) => {
    const wrap = wrapRef.current
    const p = placedById.get(id)
    if (!wrap || !p) return
    setView((v) => ({ k: v.k, x: wrap.clientWidth / 2 - (p.x + p.w / 2) * v.k, y: wrap.clientHeight / 2 - p.y * v.k }))
  }

  // Trascinare una voce sopra un'altra la sposta lì sotto, con le sue sotto-voci.
  const dropTargetAt = (clientX: number, clientY: number, draggedId: string) => {
    const element = document.elementFromPoint(clientX, clientY)
    const id = element instanceof Element ? element.closest('[data-node-id]')?.getAttribute('data-node-id') : null
    if (!id) return null
    const current = nodesRef.current
    const dragged = current.find((n) => n.id === draggedId)
    if (!dragged || dragged.parentId === id || subtreeIds(current, draggedId).has(id)) return null
    return id
  }

  const onNodePointerDown = (event: ReactPointerEvent<HTMLDivElement>, id: string) => {
    if (event.button !== 0 || id === MIND_ROOT_ID) return
    const target = event.target as HTMLElement
    if (target.closest('button, input')) return
    nodeDragRef.current = { id, startX: event.clientX, startY: event.clientY, moved: false, over: null }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onNodePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = nodeDragRef.current
    if (!drag) return
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return
    drag.moved = true
    drag.over = dropTargetAt(event.clientX, event.clientY, drag.id)
    setNodeDrag({ id: drag.id, x: event.clientX, y: event.clientY, over: drag.over })
  }

  const onNodePointerUp = () => {
    const drag = nodeDragRef.current
    nodeDragRef.current = null
    if (!drag?.moved) return
    setNodeDrag(null)
    suppressClick.current = true
    if (drag.over) reparent(drag.id, drag.over)
  }
  const suppressClick = useRef(false)

  const isOnNode = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('[data-node]'))

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (isOnNode(event.target)) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      dragRef.current = { moved: true, startX: event.clientX, startY: event.clientY, pinch: Math.hypot(a.x - b.x, a.y - b.y) }
    } else {
      dragRef.current = { moved: false, startX: event.clientX, startY: event.clientY, pinch: null }
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const last = pointers.current.get(event.pointerId)
    const drag = dragRef.current
    if (!last || !drag) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size === 2 && drag.pinch) {
      const [a, b] = [...pointers.current.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, distance / drag.pinch)
      drag.pinch = distance
      return
    }
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return
    if (!drag.moved) { drag.moved = true; setPanning(true) }
    const dx = event.clientX - last.x
    const dy = event.clientY - last.y
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.delete(event.pointerId)
    const drag = dragRef.current
    if (pointers.current.size === 0) {
      // Un clic sullo sfondo (senza trascinare) chiude il pannello della voce.
      if (drag && !drag.moved) setSelectedId(null)
      dragRef.current = null
      setPanning(false)
    } else if (drag) {
      drag.pinch = null
    }
  }

  // Mette un'attività del To Do nella mappa, sotto una categoria (dal pannello o trascinandola su una voce).
  const placeTask = (taskId: string, parentId: string) => {
    const task = taskById.get(taskId)
    if (!task) return
    const outcome = attachTask(nodesRef.current, task, parentId)
    if ('error' in outcome) {
      showToast(outcome.error)
      if (outcome.nodeId) { setSelectedId(outcome.nodeId); focusNode(outcome.nodeId) }
      return
    }
    if (collapsed.has(parentId)) toggleCollapsed(parentId)
    commit(outcome.nodes)
    setSelectedId(outcome.nodeId)
    setDayChoice((current) => ({ ...current, [taskId]: '' }))
    showToast(`«${task.title}» è nella mappa sotto «${nodesRef.current.find((n) => n.id === parentId)?.title}»`)
  }

  // --- Tastiera ------------------------------------------------------------
  const isVisible = (id: string) => {
    const wrap = wrapRef.current
    const p = placedById.get(id)
    if (!wrap || !p) return true
    const v = viewRef.current
    const left = v.x + p.x * v.k
    const right = v.x + (p.x + p.w) * v.k
    const top = v.y + p.y * v.k
    return left >= 0 && right <= wrap.clientWidth && top >= 20 && top <= wrap.clientHeight - 20
  }
  const goTo = (id: string | undefined) => {
    if (!id) return
    setSelectedId(id)
    if (!isVisible(id)) focusNode(id)
  }
  const navigate = (key: string, id: string) => {
    const current = nodesRef.current
    const node = current.find((n) => n.id === id)
    if (!node) return
    const side = placedById.get(id)?.side || 1
    const kids = collapsed.has(id) ? [] : childrenOf(current, id)
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      if (!node.parentId) return
      const siblings = childrenOf(current, node.parentId).filter((s) => (placedById.get(s.id)?.side || 1) === side)
      const index = siblings.findIndex((s) => s.id === id)
      goTo(siblings[index + (key === 'ArrowUp' ? -1 : 1)]?.id)
      return
    }
    const outward = (key === 'ArrowRight') === (side === 1)
    if (id === MIND_ROOT_ID) {
      goTo(kids.find((k) => (placedById.get(k.id)?.side || 1) === (key === 'ArrowRight' ? 1 : -1))?.id)
    } else if (outward) {
      goTo(kids[0]?.id)
    } else {
      goTo(node.parentId || undefined)
    }
  }

  const keyActions = useRef({ addChild, remove, undo, redo, navigate })
  keyActions.current = { addChild, remove, undo, redo, navigate }
  useEffect(() => { selectedRef.current = selectedId }, [selectedId])

  useEffect(() => {
    if (mode !== 'map') return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = Boolean(target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable))
      const mod = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      const actions = keyActions.current
      if (mod && (key === 'z' || key === 'y')) {
        if (typing) return // nei campi vale l'annulla del browser
        event.preventDefault()
        if (key === 'y' || event.shiftKey) actions.redo()
        else actions.undo()
        return
      }
      if (typing || mod || event.altKey) return
      const id = selectedRef.current
      if (!id) return
      const node = nodesRef.current.find((n) => n.id === id)
      if (!node) return
      switch (event.key) {
        case 'Tab':
          event.preventDefault()
          actions.addChild(id)
          break
        case 'Enter':
          event.preventDefault()
          if (node.parentId) actions.addChild(node.parentId, id)
          else actions.addChild(id)
          break
        case 'Delete':
        case 'Backspace':
          event.preventDefault()
          actions.remove(id)
          break
        case 'F2':
          event.preventDefault()
          setEditingId(id)
          break
        case 'Escape':
          setSelectedId(null)
          break
        case 'ArrowUp':
        case 'ArrowDown':
        case 'ArrowLeft':
        case 'ArrowRight':
          event.preventDefault()
          actions.navigate(event.key, id)
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode])

  // --- Dati derivati ------------------------------------------------------
  const selected = nodes.find((n) => n.id === selectedId) || null
  const pathOf = (id: string) => {
    const byId = new Map(nodesRef.current.map((n) => [n.id, n]))
    const names: string[] = []
    let node = byId.get(id)
    while (node && node.parentId) { node = byId.get(node.parentId); if (node && node.id !== MIND_ROOT_ID) names.unshift(node.title) }
    return names.join(' › ')
  }
  const items = useMemo(
    () => todoItems(nodes, tasks, today, { onlyLinked: listScope === 'linked', includeDone: showDone }),
    [nodes, tasks, today, listScope, showDone],
  )
  const upcomingItems = useMemo(
    () => todoItems(nodes, tasks, today, { onlyLinked: true }).filter((item) => item.due).slice(0, 12),
    [nodes, tasks, today],
  )
  const openLinked = (n: MindNode) => n.taskIds.filter((id) => taskById.get(id) && taskById.get(id)!.status !== 'done').length

  const openItem = (item: TodoItem) => {
    if (item.nodeId) {
      setMode('map')
      setSelectedId(item.nodeId)
      setTimeout(() => focusNode(item.nodeId!), 30)
    } else {
      window.location.href = '/todo'
    }
  }

  const toggleItem = (item: TodoItem) => {
    if (item.kind === 'node') {
      update(item.id, { status: item.done ? 'todo' : 'done' })
    } else {
      const task = taskById.get(item.id)
      if (task) void toggleTaskDone(task)
    }
  }

  if (!isAdmin) return <main className={styles.page}><p className={styles.notice}>La mappa mentale è solo del titolare.</p></main>

  const linkedTasks = selected ? selected.taskIds.map((id) => taskById.get(id)).filter((t): t is MindTask => Boolean(t)) : []
  const missingLinks = selected ? selected.taskIds.filter((id) => !taskById.has(id)).length : 0
  const linkable = selected
    ? tasks.filter((t) => t.status !== 'done' && !selected.taskIds.includes(t.id)).sort((a, b) => (a.title || '').localeCompare(b.title || '', 'it'))
    : []

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>MAPPA MENTALE · crm.speaqi.com/mindmap</p>
          <h1>Le mie attività</h1>
          <p className={styles.sub}>Trascina lo sfondo per spostarti, la rotella per lo zoom, una voce sopra un’altra per spostarla. Doppio clic per aggiungere. Si salva da sola.</p>
        </div>
        <div className={styles.headerActions}>
          <span className={`${styles.saveState} ${saveState === 'error' ? styles.saveError : ''}`}>
            {saveState === 'saving' ? 'Salvataggio…' : saveState === 'pending' ? 'Modifiche in corso…' : saveState === 'saved' ? 'Salvato' : saveState === 'error' ? 'Non salvato' : version ? '' : 'Mappa di partenza'}
          </span>
          <div className={styles.tabs} role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'map'} className={mode === 'map' ? styles.tabOn : ''} onClick={() => setMode('map')}>🧠 Mappa</button>
            <button type="button" role="tab" aria-selected={mode === 'list'} className={mode === 'list' ? styles.tabOn : ''} onClick={() => setMode('list')}>☑ Cose da fare</button>
          </div>
          {mode === 'map' && <button type="button" className="btn btn-primary" onClick={() => addChild(MIND_ROOT_ID)}>+ Progetto</button>}
        </div>
      </header>

      {unavailable && <p className={styles.notice}>La tabella della mappa non è ancora nel database (migration <code>mind_maps</code>): le modifiche restano su questo browser.</p>}
      {conflict && <p className={styles.notice}>La mappa è stata modificata da un’altra scheda. <button type="button" onClick={() => void load()}>Ricarica</button></p>}
      {error && <p className={styles.error}>{error} <button type="button" onClick={() => void load()}>Riprova</button></p>}
      {tasksError && <p className={styles.notice}>To Do non letto: {tasksError} <button type="button" onClick={() => void loadTasks()}>Riprova</button></p>}

      {loading ? <p className={styles.empty}>Caricamento…</p> : nodes.length > 0 && mode === 'map' && (
        <div className={styles.layout}>
          <div
            ref={wrapRef}
            className={`${styles.canvasWrap} ${panning ? styles.panning : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={(event) => { if (!isOnNode(event.target)) addChild(MIND_ROOT_ID) }}
          >
            <div className={styles.zoomBar} onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
              <button type="button" onClick={undo} disabled={!historySize.past} aria-label="Annulla" title="Annulla (Ctrl+Z)">↶</button>
              <button type="button" onClick={redo} disabled={!historySize.future} aria-label="Ripeti" title="Ripeti (Ctrl+Shift+Z)">↷</button>
              <span className={styles.sep} />
              <button type="button" onClick={() => zoomCenter(1 / 1.2)} aria-label="Riduci">−</button>
              <span>{Math.round(view.k * 100)}%</span>
              <button type="button" onClick={() => zoomCenter(1.2)} aria-label="Ingrandisci">+</button>
              <button type="button" onClick={fit}>Adatta</button>
            </div>
            <div className={styles.hint}>Trascina una voce su un’altra per spostarla · Tab sotto-attività · Invio voce accanto · F2 rinomina · Canc elimina · Ctrl+Z annulla</div>
            <div className={styles.viewport} style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
              <svg className={styles.lines} width={width} height={height} aria-hidden>
                {placed.filter((p) => p.node.parentId && placedById.has(p.node.parentId)).map((p) => {
                  const parent = placedById.get(p.node.parentId!)!
                  const fromX = p.side === 1 ? parent.x + parent.w : parent.x
                  const toX = p.side === 1 ? p.x : p.x + p.w
                  const mid = (fromX + toX) / 2
                  return <path key={p.node.id} d={`M${fromX},${parent.y} C${mid},${parent.y} ${mid},${p.y} ${toX},${p.y}`} stroke={branchColor(nodes, p.node.id)} strokeWidth={p.node.parentId === MIND_ROOT_ID ? 3 : 2} fill="none" opacity={0.75} />
                })}
              </svg>
              {placed.map((p) => {
                const n = p.node
                const isRoot = n.id === MIND_ROOT_ID
                const color = isRoot ? '#16192e' : branchColor(nodes, n.id)
                const hasKids = nodes.some((c) => c.parentId === n.id)
                const progress = n.parentId === MIND_ROOT_ID ? progressOf(nodes, n.id) : null
                const status = effectiveStatus(n, taskById)
                const overdue = n.due && status !== 'done' && n.due < today
                const linked = openLinked(n)
                return (
                  <div
                    key={n.id}
                    data-node
                    data-node-id={n.id}
                    className={`${styles.node} ${isRoot ? styles.root : ''} ${n.parentId === MIND_ROOT_ID ? styles.branch : ''} ${status === 'done' ? styles.done : ''} ${taskDropOver === n.id ? styles.dropTarget : ''} ${selectedId === n.id ? styles.selected : ''} ${hasKids && !isRoot ? (p.side === 1 ? styles.hasKidsRight : styles.hasKidsLeft) : ''} ${nodeDrag?.id === n.id ? styles.dragging : ''} ${nodeDrag?.over === n.id ? styles.dropTarget : ''}`}
                    style={{ left: p.x, top: p.y, width: p.w, ['--c' as string]: color }}
                    onClick={() => { if (suppressClick.current) { suppressClick.current = false; return } setSelectedId(n.id) }}
                    onDoubleClick={(event) => { event.stopPropagation(); if (editingId !== n.id) addChild(n.id) }}
                    onPointerDown={(event) => onNodePointerDown(event, n.id)}
                    onPointerMove={onNodePointerMove}
                    onPointerUp={onNodePointerUp}
                    onPointerCancel={() => { nodeDragRef.current = null; setNodeDrag(null) }}
                    onDragOver={(event) => {
                      if (!event.dataTransfer.types.includes(TASK_DRAG_TYPE)) return
                      event.preventDefault()
                      if (taskDropOver !== n.id) setTaskDropOver(n.id)
                    }}
                    onDragLeave={() => setTaskDropOver((current) => (current === n.id ? null : current))}
                    onDrop={(event) => {
                      const taskId = event.dataTransfer.getData(TASK_DRAG_TYPE)
                      setTaskDropOver(null)
                      if (!taskId) return
                      event.preventDefault()
                      placeTask(taskId, n.id)
                    }}
                    role="button"
                    tabIndex={0}
                    title="Clic: modifica · doppio clic: aggiungi una sotto-attività"
                    onKeyDown={(event) => { if (event.key === 'Enter') setSelectedId(n.id) }}
                  >
                    <span className={`${styles.dot} ${styles[`st_${status}`]}`} aria-label={MIND_STATUSES.find((s) => s.value === status)?.label} />
                    {editingId === n.id ? (
                      <input
                        className={styles.inlineInput}
                        defaultValue={n.title}
                        maxLength={120}
                        autoFocus
                        onFocus={(event) => event.target.select()}
                        onDoubleClick={(event) => event.stopPropagation()}
                        onBlur={(event) => { if (editingRef.current === n.id) finishEdit(n.id, event.target.value) }}
                        onKeyDown={(event) => {
                          event.stopPropagation()
                          if (event.key === 'Enter') { event.preventDefault(); finishEdit(n.id, event.currentTarget.value) }
                          else if (event.key === 'Tab') { event.preventDefault(); finishEdit(n.id, event.currentTarget.value, 'child') }
                          else if (event.key === 'Escape') { event.preventDefault(); setEditingId(null) }
                        }}
                      />
                    ) : <span className={styles.title}>{n.title}</span>}
                    {linked > 0 && <span className={styles.linked} title="Attività del To Do aperte">☑ {linked}</span>}
                    {n.due && <span className={`${styles.due} ${overdue ? styles.overdue : ''}`}>{formatDay(n.due)}</span>}
                    {progress && progress.total > 0 && <span className={styles.progress}>{progress.done}/{progress.total}</span>}
                    {hasKids && (
                      <button
                        type="button"
                        className={`${styles.fold} ${p.side === -1 && !isRoot ? styles.foldLeft : ''}`}
                        onClick={(event) => { event.stopPropagation(); toggleCollapsed(n.id) }}
                        onDoubleClick={(event) => event.stopPropagation()}
                        aria-label={collapsed.has(n.id) ? 'Apri' : 'Chiudi'}
                      >
                        {collapsed.has(n.id) ? `+${childrenOf(nodes, n.id).length}` : '−'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {nodeDrag && (
            <div className={styles.ghost} style={{ left: nodeDrag.x + 14, top: nodeDrag.y + 10 }}>
              {nodes.find((n) => n.id === nodeDrag.id)?.title}
              <small>{nodeDrag.over ? `→ sotto «${nodes.find((n) => n.id === nodeDrag.over)?.title}»` : 'Lascia sopra una voce'}</small>
            </div>
          )}
          <aside className={styles.side}>
            {selected ? (
              <div className={styles.panel}>
                <div className={styles.panelHead}>
                  <strong>{selected.id === MIND_ROOT_ID ? 'Voce centrale' : pathOf(selected.id) || 'Progetto'}</strong>
                  <button type="button" className={styles.close} onClick={() => setSelectedId(null)} aria-label="Chiudi">×</button>
                </div>
                <label>Titolo
                  <input id="mindmap-title" value={selected.title} maxLength={120} onChange={(e) => update(selected.id, { title: e.target.value })} onBlur={(e) => { if (!e.target.value.trim()) update(selected.id, { title: 'Senza titolo' }) }} />
                </label>
                <div className={styles.row2}>
                  <label>Stato
                    <select value={selected.status} onChange={(e) => update(selected.id, { status: e.target.value as MindStatus })}>
                      {MIND_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </label>
                  <label>Scadenza
                    <input type="date" value={selected.due || ''} onChange={(e) => update(selected.id, { due: e.target.value || null })} />
                  </label>
                </div>
                {selected.parentId === MIND_ROOT_ID && (
                  <div className={styles.colors}>
                    {BRANCH_COLORS.map((c) => (
                      <button key={c} type="button" style={{ background: c }} className={selected.color === c ? styles.colorOn : ''} onClick={() => update(selected.id, { color: c })} aria-label={`Colore ${c}`} />
                    ))}
                  </div>
                )}
                <label>Note
                  <textarea rows={4} maxLength={2000} value={selected.note} onChange={(e) => update(selected.id, { note: e.target.value })} placeholder="Appunti, prossimo passo, contatti…" />
                </label>

                {selected.id !== MIND_ROOT_ID && (
                  <div className={styles.taskBox}>
                    <strong>Cose da fare collegate (To Do)</strong>
                    {linkedTasks.length === 0 && <p className={styles.muted}>Nessuna attività collegata.</p>}
                    <ul className={styles.taskList}>
                      {linkedTasks.map((t) => {
                        const due = dayOf(t.due_date)
                        return (
                          <li key={t.id} className={t.status === 'done' ? styles.taskDone : ''}>
                            <input type="checkbox" checked={t.status === 'done'} onChange={() => void toggleTaskDone(t)} aria-label="Fatta" />
                            <span className={styles.taskTitle}>{t.title}</span>
                            {due && <span className={`${styles.due} ${due < today && t.status !== 'done' ? styles.overdue : ''}`}>{formatDay(due)}</span>}
                            <button type="button" className={styles.unlink} onClick={() => unlinkTask(selected.id, t.id)} aria-label="Scollega" title="Scollega (resta nel To Do)">×</button>
                          </li>
                        )
                      })}
                    </ul>
                    {missingLinks > 0 && <p className={styles.muted}>{missingLinks} collegate non più nel To Do.</p>}
                    <button type="button" className="btn btn-ghost" onClick={() => void createTaskFor(selected)}>+ Crea nel To Do</button>
                    {linkable.length > 0 && (
                      <div className={styles.linkRow}>
                        <select value={linkChoice} onChange={(e) => setLinkChoice(e.target.value)} aria-label="Attività da collegare">
                          <option value="">Collega un’attività esistente…</option>
                          {linkable.map((t) => <option key={t.id} value={t.id}>{t.title}{t.due_date ? ` · ${formatDay(dayOf(t.due_date)!)}` : ''}</option>)}
                        </select>
                        <button type="button" className="btn btn-ghost" disabled={!linkChoice} onClick={() => { linkTask(selected.id, linkChoice); setLinkChoice('') }}>Collega</button>
                      </div>
                    )}
                  </div>
                )}

                <div className={styles.panelActions}>
                  <button type="button" className="btn btn-primary" onClick={() => addChild(selected.id)}>+ Sotto-attività</button>
                  {selected.id !== MIND_ROOT_ID && <>
                    <button type="button" className="btn btn-ghost" onClick={() => move(selected.id, -1)} aria-label="Sposta su">↑</button>
                    <button type="button" className="btn btn-ghost" onClick={() => move(selected.id, 1)} aria-label="Sposta giù">↓</button>
                    <button type="button" className={`btn btn-ghost ${styles.danger}`} onClick={() => remove(selected.id)}>Elimina</button>
                  </>}
                </div>
              </div>
            ) : (
              <div className={styles.panel}>
                <strong>Prossime scadenze</strong>
                {upcomingItems.length === 0 ? <p className={styles.muted}>Nessuna scadenza aperta.</p> : (
                  <ul className={styles.deadlines}>
                    {upcomingItems.map((item) => (
                      <li key={item.key}>
                        <button type="button" onClick={() => openItem(item)} style={{ ['--c' as string]: item.nodeId ? branchColor(nodes, item.nodeId) : '#94a3b8' }}>
                          <span className={`${styles.due} ${item.bucket === 'overdue' ? styles.overdue : ''}`}>{formatDay(item.due!)}</span>
                          <span className={styles.dlTitle}>{item.kind === 'task' ? '☑ ' : ''}{item.title}</span>
                          <span className={styles.muted}>{item.nodeId ? pathOf(item.nodeId) || nodes.find((n) => n.id === item.nodeId)?.title : ''}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button type="button" className="btn btn-ghost" onClick={() => setMode('list')}>Tutte le cose da fare →</button>
                <p className={styles.muted}>Seleziona una voce sulla mappa per modificarla e collegarle attività del To Do.</p>
              </div>
            )}
          </aside>
        </div>
      )}

      {!loading && mode === 'map' && nodes.length > 0 && (() => {
        const pending = tasks.filter((t) => t.status !== 'done')
        const unplaced = pending.filter((t) => !nodeOfTask(nodes, t.id))
        const shown = sortDayTasks(dayFilter === 'unplaced' ? unplaced : pending)
        const options = categoryOptions(nodes)
        return (
          <section className={styles.day}>
            <div className={styles.dayHead}>
              <div>
                <h2>La mia giornata <span>il To Do di «Il mio lavoro»</span></h2>
                <p className={styles.muted}>Scegli una categoria, oppure trascina l’attività sopra una voce della mappa.</p>
              </div>
              <div className={styles.tabs}>
                <button type="button" className={dayFilter === 'unplaced' ? styles.tabOn : ''} onClick={() => setDayFilter('unplaced')}>Da mettere nella mappa {unplaced.length}</button>
                <button type="button" className={dayFilter === 'all' ? styles.tabOn : ''} onClick={() => setDayFilter('all')}>Tutte {pending.length}</button>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => void loadTasks()}>Aggiorna</button>
            </div>
            {shown.length === 0 ? (
              <p className={styles.empty}>{dayFilter === 'unplaced' ? 'Tutte le attività aperte sono già nella mappa. 🎉' : 'Nessuna attività aperta nel To Do.'}</p>
            ) : (
              <ul className={styles.dayList}>
                {shown.map((t) => {
                  const due = dayOf(t.due_date)
                  const node = nodeOfTask(nodes, t.id)
                  return (
                    <li
                      key={t.id}
                      draggable={!node}
                      onDragStart={(event) => { event.dataTransfer.setData(TASK_DRAG_TYPE, t.id); event.dataTransfer.effectAllowed = 'link' }}
                      onDragEnd={() => setTaskDropOver(null)}
                      className={node ? styles.dayPlaced : ''}
                      style={{ ['--c' as string]: node ? branchColor(nodes, node.id) : '#94a3b8' }}
                    >
                      <input type="checkbox" checked={false} onChange={() => void toggleTaskDone(t)} aria-label="Fatta" />
                      {!node && <span className={styles.grip} aria-hidden>⠿</span>}
                      <span className={styles.dayTitle}>{t.title || 'Senza titolo'}</span>
                      {t.area && <span className={styles.source}>{TODO_AREAS.find((a) => a.key === t.area)?.label || t.area}</span>}
                      {due ? <span className={`${styles.due} ${due < today ? styles.overdue : ''}`}>{formatDay(due)}</span> : <span className={styles.muted}>—</span>}
                      {node ? (
                        <button type="button" className={styles.dayWhere} onClick={() => { setSelectedId(node.id); focusNode(node.id) }}>
                          🧠 {pathOf(node.id) ? `${pathOf(node.id)} › ` : ''}{node.title}
                        </button>
                      ) : (
                        <span className={styles.dayPick}>
                          <select value={dayChoice[t.id] ?? suggestedCategory(nodes, t.area)} onChange={(event) => setDayChoice((current) => ({ ...current, [t.id]: event.target.value }))} aria-label="Categoria">
                            <option value="">Metti in…</option>
                            {options.map((o) => <option key={o.id} value={o.id}>{`${'\u00a0\u00a0'.repeat(o.depth - 1)}${o.depth > 1 ? '↳ ' : ''}${o.label}`}</option>)}
                          </select>
                          <button type="button" className="btn btn-ghost btn-sm" disabled={!(dayChoice[t.id] ?? suggestedCategory(nodes, t.area))} onClick={() => placeTask(t.id, dayChoice[t.id] ?? suggestedCategory(nodes, t.area))}>Aggiungi</button>
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })()}

      {!loading && mode === 'list' && (
        <section className={styles.listView}>
          <div className={styles.listFilters}>
            <div className={styles.tabs}>
              <button type="button" className={listScope === 'all' ? styles.tabOn : ''} onClick={() => setListScope('all')}>Mappa + tutto il To Do</button>
              <button type="button" className={listScope === 'linked' ? styles.tabOn : ''} onClick={() => setListScope('linked')}>Solo mappa e attività collegate</button>
            </div>
            <label className={styles.check}><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Mostra le fatte</label>
            <Link href="/todo" className="btn btn-ghost">Apri il To Do ↗</Link>
          </div>
          {items.length === 0 ? <p className={styles.empty}>Niente da fare. 🎉</p> : TODO_BUCKETS.map((bucket) => {
            const rows = items.filter((item) => item.bucket === bucket.key)
            if (!rows.length) return null
            return (
              <div key={bucket.key} className={styles.bucket}>
                <h2 className={bucket.key === 'overdue' ? styles.bucketOverdue : ''}>{bucket.label} <span>{rows.length}</span></h2>
                <ul className={styles.rows}>
                  {rows.map((item) => {
                    const color = item.nodeId ? branchColor(nodes, item.nodeId) : '#94a3b8'
                    const where = item.nodeId
                      ? (item.kind === 'node' ? pathOf(item.nodeId) : [pathOf(item.nodeId), nodes.find((n) => n.id === item.nodeId)?.title].filter(Boolean).join(' › '))
                      : 'To Do, non collegata alla mappa'
                    return (
                      <li key={item.key} style={{ ['--c' as string]: color }} className={item.done ? styles.rowDone : ''}>
                        <input type="checkbox" checked={item.done} onChange={() => toggleItem(item)} aria-label="Fatta" />
                        <button type="button" className={styles.rowMain} onClick={() => openItem(item)}>
                          <span className={styles.rowTitle}>{item.title}</span>
                          <span className={styles.muted}>{where}</span>
                        </button>
                        <span className={styles.source}>{item.kind === 'task' ? 'To Do' : 'Mappa'}</span>
                        {item.due ? <span className={`${styles.due} ${item.bucket === 'overdue' ? styles.overdue : ''}`}>{formatDay(item.due)}</span> : <span className={styles.muted}>—</span>}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </section>
      )}
    </main>
  )
}

async function fetchWithVersion(nodes: MindNode[], version: number) {
  return apiFetch<{ version: number }>('/api/mindmap', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nodes, version }),
  })
}

const TASK_DRAG_TYPE = 'application/x-speaqi-task'

/** Prima le scadute e quelle di oggi, poi per scadenza; senza data in fondo. */
function sortDayTasks(list: MindTask[]) {
  return [...list].sort((a, b) => {
    const da = dayOf(a.due_date)
    const db = dayOf(b.due_date)
    if (da && db && da !== db) return da < db ? -1 : 1
    if (da && !db) return -1
    if (!da && db) return 1
    return (a.title || '').localeCompare(b.title || '', 'it')
  })
}
