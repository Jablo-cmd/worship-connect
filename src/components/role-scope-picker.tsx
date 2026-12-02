'use client'
import { useState } from 'react'
import type { ScopeOpt } from '@/lib/scopes'

export type PickRole = { id: string; name: string; assignable_scopes: string[] }

const sel = 'rounded border border-slate-300 px-2 py-1.5 text-sm'

/** Role + scope picker. The scope list only offers scope types the chosen role can be assigned at. */
export function RoleScopePicker({ roles, scopes, roleName = 'role', scopeName = 'scope', allowNoRole = false, noRoleLabel = 'Member (default)', onChange, disabled }: {
  roles: PickRole[]; scopes: ScopeOpt[]; roleName?: string; scopeName?: string; allowNoRole?: boolean; noRoleLabel?: string
  onChange?: (role: string, scope: string) => void; disabled?: boolean
}) {
  const [roleId, setRoleId] = useState('')
  const [scopeVal, setScopeVal] = useState('organisation')
  const role = roles.find((r) => r.id === roleId)
  const allowed = role?.assignable_scopes ?? ['organisation']
  const options = [
    ...(allowed.includes('organisation') ? [{ value: 'organisation', label: 'Whole church' }] : []),
    ...scopes.filter((s) => allowed.includes(s.type)).map((s) => ({ value: s.value, label: `${s.label} (${s.type})` })),
  ]
  const effective = options.some((o) => o.value === scopeVal) ? scopeVal : (options[0]?.value ?? '')
  const needsScope = !!role && !(allowed.length === 1 && allowed[0] === 'organisation')
  const emit = (r: string, s: string) => onChange?.(r, s)
  const pick = (r: string) => {
    setRoleId(r)
    const a = roles.find((x) => x.id === r)?.assignable_scopes ?? ['organisation']
    const first = a.includes('organisation') ? 'organisation' : (scopes.find((s) => a.includes(s.type))?.value ?? '')
    setScopeVal(first); emit(r, first)
  }
  return (
    <div className="flex flex-wrap items-end gap-2">
      <select name={roleName} aria-label="Role" value={roleId} disabled={disabled} onChange={(e) => pick(e.target.value)} className={sel}>
        <option value="">{allowNoRole ? noRoleLabel : 'Choose role…'}</option>
        {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      {needsScope && (
        options.length > 0 ? (
          <select name={scopeName} aria-label="Scope" value={effective} disabled={disabled} className={sel}
            onChange={(e) => { setScopeVal(e.target.value); emit(roleId, e.target.value) }}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : <span className="text-xs text-amber-700">Create a matching campus, ministry, department or team first (Structure tab).</span>
      )}
      {!needsScope && <input type="hidden" name={scopeName} value="organisation" />}
    </div>
  )
}
