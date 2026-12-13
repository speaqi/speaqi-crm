'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCRMContext } from '@/components/layout/CRMContext'
import { apiFetch } from '@/lib/api'
import {
  BRANCH_COLORS,
  MAX_MIND_NODES,
  MIND_ROOT_ID,
  MIND_STATUSES,
  branchColor,
  childrenOf,
  newNodeId,
  progressOf,
  subtreeIds,
  upcoming,
  type MindNode,
  type MindStatus,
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
  const [zoom, setZoom] = useState(1)
  const [today] = useState(romeToday)
  const versionRef = useRef(0)
  const dirtyRef = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savingRef = useRef(false)
  const nodesRef = useRef<MindNode[]>([])
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const centeredRef = useRef(false)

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
          if (Array.isArray(local) && local.some((n) => n?.id === MIND_ROOT_ID)) list = local
        } catch { /* copia locale illeggibile: si riparte dalla mappa di partenza */ }
      }
      setNodes(list)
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

  useEffect(() => { void load() }, [load])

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

  const commit = useCallback((next: MindNode[]) => {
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
    commit(nodesRef.current.map((n) => (n.id === id ? { ...n, ...patch } : n)))
  }

  const addChild = (parentId: string) => {
    const current = nodesRef.current
    if (current.length >= MAX_MIND_NODES) { showToast(`Al massimo ${MAX_MIND_NODES} voci`); return }
    const siblings = childrenOf(current, parentId)
    const node: MindNode = {
      id: newNodeId(),
      parentId,
      title: parentId === MIND_ROOT_ID ? 'Nuovo progetto' : 'Nuova attività',
      note: '',
      status: 'todo',
      due: null,
      color: parentId === MIND_ROOT_ID ? BRANCH_COLORS[siblings.length % BRANCH_COLORS.length] : null,
      order: siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0,
    }
    if (collapsed.has(parentId)) toggleCollapsed(parentId)
    commit([...current, node])
    setSelectedId(node.id)
  }

  const remove = (id: string) => {
    if (id === MIND_ROOT_ID) return
    const ids = subtreeIds(nodesRef.current, id)
    const node = nodesRef.current.find((n) => n.id === id)
    const extra = ids.size > 1 ? ` e le sue ${ids.size - 1} sotto-voci` : ''
    if (!window.confirm(`Eliminare «${node?.title}»${extra}?`)) return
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

  const { placed, width, height } = useMemo(
    () => (nodes.length ? layout(nodes, collapsed) : { placed: [], width: 0, height: 0 }),
    [nodes, collapsed],
  )
  const placedById = useMemo(() => new Map(placed.map((p) => [p.node.id, p])), [placed])
  // All'apertura la mappa parte dalla voce centrale.
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap || centeredRef.current || !placed.length) return
    centeredRef.current = true
    const fit = Math.min(1, (wrap.clientWidth - 16) / width)
    if (fit < 1) setZoom(Math.max(0.6, +fit.toFixed(2)))
    requestAnimationFrame(() => {
      wrap.scrollLeft = (wrap.scrollWidth - wrap.clientWidth) / 2
      wrap.scrollTop = (wrap.scrollHeight - wrap.clientHeight) / 2
    })
  }, [placed, width])
  const selected = nodes.find((n) => n.id === selectedId) || null
  const deadlines = useMemo(() => upcoming(nodes, today), [nodes, today])
  const pathOf = (id: string) => {
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const names: string[] = []
    let node = byId.get(id)
    while (node && node.parentId) { node = byId.get(node.parentId); if (node && node.id !== MIND_ROOT_ID) names.unshift(node.title) }
    return names.join(' › ')
  }

  if (!isAdmin) return <main className={styles.page}><p className={styles.notice}>La mappa mentale è solo del titolare.</p></main>

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>MAPPA MENTALE · crm.speaqi.com/mindmap</p>
          <h1>Le mie attività</h1>
          <p className={styles.sub}>Clicca una voce per modificarla, aggiungere sotto-attività o darle una scadenza. Si salva da sola.</p>
        </div>
        <div className={styles.headerActions}>
          <span className={`${styles.saveState} ${saveState === 'error' ? styles.saveError : ''}`}>
            {saveState === 'saving' ? 'Salvataggio…' : saveState === 'pending' ? 'Modifiche in corso…' : saveState === 'saved' ? 'Salvato' : saveState === 'error' ? 'Non salvato' : version ? '' : 'Mappa di partenza'}
          </span>
          <button type="button" className="btn btn-ghost" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))} aria-label="Riduci">−</button>
          <button type="button" className="btn btn-ghost" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
          <button type="button" className="btn btn-ghost" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))} aria-label="Ingrandisci">+</button>
          <button type="button" className="btn btn-primary" onClick={() => addChild(MIND_ROOT_ID)}>+ Progetto</button>
        </div>
      </header>

      {unavailable && <p className={styles.notice}>La tabella della mappa non è ancora nel database (migration <code>mind_maps</code>): le modifiche restano su questo browser.</p>}
      {conflict && <p className={styles.notice}>La mappa è stata modificata da un’altra scheda. <button type="button" onClick={() => void load()}>Ricarica</button></p>}
      {error && <p className={styles.error}>{error} <button type="button" onClick={() => void load()}>Riprova</button></p>}

      {loading ? <p className={styles.empty}>Caricamento…</p> : nodes.length > 0 && (
        <div className={styles.layout}>
          <div ref={wrapRef} className={styles.canvasWrap} onClick={() => setSelectedId(null)}>
            <div className={styles.canvas} style={{ width: width * zoom, height: height * zoom }}>
              <div style={{ width, height, transform: `scale(${zoom})`, transformOrigin: '0 0', position: 'relative' }}>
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
                  const overdue = n.due && n.status !== 'done' && n.due < today
                  return (
                    <div
                      key={n.id}
                      className={`${styles.node} ${isRoot ? styles.root : ''} ${n.parentId === MIND_ROOT_ID ? styles.branch : ''} ${n.status === 'done' ? styles.done : ''} ${selectedId === n.id ? styles.selected : ''} ${hasKids && !isRoot ? (p.side === 1 ? styles.hasKidsRight : styles.hasKidsLeft) : ''}`}
                      style={{ left: p.x, top: p.y, width: p.w, ['--c' as string]: color }}
                      onClick={(event) => { event.stopPropagation(); setSelectedId(n.id) }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(event) => { if (event.key === 'Enter') setSelectedId(n.id) }}
                    >
                      <span className={`${styles.dot} ${styles[`st_${n.status}`]}`} aria-label={MIND_STATUSES.find((s) => s.value === n.status)?.label} />
                      <span className={styles.title}>{n.title}</span>
                      {n.due && <span className={`${styles.due} ${overdue ? styles.overdue : ''}`}>{formatDay(n.due)}</span>}
                      {progress && progress.total > 0 && <span className={styles.progress}>{progress.done}/{progress.total}</span>}
                      {hasKids && (
                        <button
                          type="button"
                          className={`${styles.fold} ${p.side === -1 && !isRoot ? styles.foldLeft : ''}`}
                          onClick={(event) => { event.stopPropagation(); toggleCollapsed(n.id) }}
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
          </div>

          <aside className={styles.side}>
            {selected ? (
              <div className={styles.panel}>
                <div className={styles.panelHead}>
                  <strong>{selected.id === MIND_ROOT_ID ? 'Voce centrale' : pathOf(selected.id) || 'Progetto'}</strong>
                  <button type="button" className={styles.close} onClick={() => setSelectedId(null)} aria-label="Chiudi">×</button>
                </div>
                <label>Titolo
                  <input value={selected.title} maxLength={120} onChange={(e) => update(selected.id, { title: e.target.value })} onBlur={(e) => { if (!e.target.value.trim()) update(selected.id, { title: 'Senza titolo' }) }} />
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
                  <textarea rows={5} maxLength={2000} value={selected.note} onChange={(e) => update(selected.id, { note: e.target.value })} placeholder="Appunti, prossimo passo, contatti…" />
                </label>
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
                {deadlines.length === 0 ? <p className={styles.muted}>Nessuna scadenza aperta.</p> : (
                  <ul className={styles.deadlines}>
                    {deadlines.map(({ node, overdue }) => (
                      <li key={node.id}>
                        <button type="button" onClick={() => setSelectedId(node.id)} style={{ ['--c' as string]: branchColor(nodes, node.id) }}>
                          <span className={`${styles.due} ${overdue ? styles.overdue : ''}`}>{formatDay(node.due!)}</span>
                          <span className={styles.dlTitle}>{node.title}</span>
                          <span className={styles.muted}>{pathOf(node.id)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className={styles.muted}>Seleziona una voce sulla mappa per modificarla.</p>
              </div>
            )}
          </aside>
        </div>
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
