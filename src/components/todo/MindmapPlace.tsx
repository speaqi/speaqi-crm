'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useCRMContext } from '@/components/layout/CRMContext'
import { attachTask, categoryOptions, nodeOfTask, nodePath, suggestedCategory, type MindNode } from '@/lib/mindmap'
import { changeMindmap, loadMindmap } from '@/lib/mindmap-client'
import type { Task } from '@/types'

/**
 * Nella scheda di un'attività del To Do: dove sta nella mappa mentale, o una categoria
 * in cui metterla. Solo titolare (la mappa è sua).
 */
export function MindmapPlace({ task }: { task: Task }) {
  const { showToast } = useCRMContext()
  const [nodes, setNodes] = useState<MindNode[] | null>(null)
  const [error, setError] = useState('')
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    loadMindmap()
      .then((map) => {
        if (!alive) return
        setNodes(map.nodes)
        setChoice((current) => current || suggestedCategory(map.nodes, task.area))
      })
      .catch((loadError) => { if (alive) setError(loadError instanceof Error ? loadError.message : 'Mappa non letta') })
    return () => { alive = false }
  }, [task.area])

  if (error) return <div className="todo-mindmap muted">🧠 Mappa mentale non letta: {error}</div>
  if (!nodes) return <div className="todo-mindmap muted">🧠 Mappa mentale…</div>

  const placed = nodeOfTask(nodes, task.id)
  if (placed) {
    return (
      <div className="todo-mindmap">
        🧠 Nella mappa: <Link href={`/mindmap?voce=${placed.id}`}>{nodePath(nodes, placed.id)}</Link>
      </div>
    )
  }

  const options = categoryOptions(nodes)
  const add = async () => {
    if (!choice || busy) return
    setBusy(true)
    const mindTask = {
      id: task.id,
      title: task.title || task.note || 'Senza titolo',
      due_date: task.due_date || null,
      status: task.status,
      progress_state: task.progress_state || null,
    }
    const outcome = await changeMindmap<string>((current) => {
      const attached = attachTask(current, mindTask, choice)
      return 'error' in attached ? { error: attached.error } : { nodes: attached.nodes, result: attached.nodeId }
    })
    setBusy(false)
    if ('error' in outcome) { showToast(outcome.error); return }
    setNodes(outcome.nodes)
    showToast(`Aggiunta alla mappa: ${nodePath(outcome.nodes, outcome.result)}`)
  }

  return (
    <div className="todo-mindmap">
      <span>🧠 Aggiungi alla mappa in</span>
      <select value={choice} onChange={(event) => setChoice(event.target.value)} aria-label="Categoria della mappa mentale">
        <option value="">scegli una categoria…</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>{`${'\u00a0\u00a0'.repeat(option.depth - 1)}${option.depth > 1 ? '↳ ' : ''}${option.label}`}</option>
        ))}
      </select>
      <button type="button" className="btn btn-ghost btn-sm" disabled={!choice || busy} onClick={() => void add()}>
        {busy ? 'Aggiungo…' : 'Aggiungi'}
      </button>
    </div>
  )
}
