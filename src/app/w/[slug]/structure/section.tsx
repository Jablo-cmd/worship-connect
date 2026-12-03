'use client'
import { useKeepInput } from '@/lib/use-keep-input'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { addNode, archiveNode, type Kind } from './actions'

export type Item = { id: string; name: string; parentLabel?: string; category?: string | null; space?: string; code?: string | null }
export type SpaceOpt = { value: string; label: string }
export type ParentOpt = { value: string; label: string; group: string }

const input = 'rounded border border-slate-300 px-3 py-2 text-sm'

function ItemRow({ slug, kind, item }: { slug: string; kind: Kind; item: Item }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div>
        <span className="font-medium">{item.name}</span>
        {item.code && <span className="ml-2 rounded bg-emerald-50 px-2 py-0.5 font-mono text-xs text-emerald-800" title="Number prefix">{item.code}</span>}
        {item.space && <span className="ml-2 rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">{item.space}</span>}
        {item.category && <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{item.category}</span>}
        {item.parentLabel && <span className="ml-2 text-xs text-slate-500">in {item.parentLabel}</span>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </div>
      <button disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
        onClick={() => { if (confirm(`Archive "${item.name}"? It will be hidden but its history is kept.`)) start(async () => setError((await archiveNode(slug, kind, item.id)).error ?? null)) }}>
        Archive</button>
    </li>
  )
}

export function StructureSection({ slug, kind, title, noun, items, parents, categories, spaces }:
  { slug: string; kind: Kind; title: string; noun: string; items: Item[]; parents?: ParentOpt[]; categories?: string[]; spaces?: SpaceOpt[] }) {
  const [state, action] = useActionState(addNode.bind(null, slug, kind), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) formRef.current?.reset() }, [state])
  const groups = [...new Set((parents ?? []).map((p) => p.group))]
  return (
    <section aria-labelledby={`h-${kind}`} className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 id={`h-${kind}`} className="font-semibold">{title} ({items.length})</h2>
      <ul className="divide-y divide-slate-100">
        {items.map((i) => <ItemRow key={i.id} slug={slug} kind={kind} item={i} />)}
        {!items.length && <li className="py-2 text-sm text-slate-500">None yet. Every level is optional.</li>}
      </ul>
      <form ref={formRef} onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
        <label className="text-sm">New {noun}
          <input name="name" required maxLength={100} className={`mt-1 block ${input}`} /></label>
        {parents && (
          <label className="text-sm">Belongs to
            <select name="parent" defaultValue="" className={`mt-1 block ${input}`}>
              <option value="">(none)</option>
              {groups.map((g) => <optgroup key={g} label={g}>{parents.filter((p) => p.group === g).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</optgroup>)}
            </select></label>
        )}
        {spaces && (
          <label className="text-sm">Letters for member numbers
            <input name="code" maxLength={3} placeholder="Auto" title="1 to 3 letters, for example US for Ushers" className={`mt-1 block w-24 uppercase ${input}`} /></label>
        )}
        {spaces && (
          <label className="text-sm">Type
            <select name="space" defaultValue="general" className={`mt-1 block ${input}`}>
              {spaces.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select></label>
        )}
        {categories && (
          <label className="text-sm">Category
            <select name="category" defaultValue="" className={`mt-1 block ${input}`}>
              <option value="">(none)</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></label>
        )}
        <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Add</button>
      </form>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </section>
  )
}
