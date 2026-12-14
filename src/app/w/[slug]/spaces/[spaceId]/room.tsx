'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/browser'
import {
  PING_REPLY_LABEL, QUICK_PINGS, meetingUrl, spaceError, timeAgo,
  type ChatMessage, type Meeting, type Person, type PingRow,
} from '@/lib/spaces'

const input = 'block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'
const ghost = 'rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50'

type Props = { org: string; space: string; spaceName: string; me: string; myName: string; people: Person[]; canModerate: boolean; initialMessages: ChatMessage[]; initialMeetings: Meeting[] }

/** Chat, pings and meetings for one space. Reads go straight to the database as the signed-in member (row-level security decides what
 *  comes back); realtime only says "something changed", and the page then re-reads, so a missed broadcast can never show wrong data. */
export function SpaceRoom(p: Props) {
  const supabase = useMemo(() => createClient(), [])
  const names = useMemo(() => new Map(p.people.map((x) => [x.membership_id, x])), [p.people])
  const [messages, setMessages] = useState<ChatMessage[]>(p.initialMessages)
  const [meetings, setMeetings] = useState<Meeting[]>(p.initialMeetings)
  const [sent, setSent] = useState<PingRow[]>([])
  const [draft, setDraft] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)

  const loadMessages = useCallback(async () => {
    const { data } = await supabase.from('messages').select('id,sender_membership_id,body,created_at,edited_at,deleted_at').eq('space_id', p.space).order('created_at', { ascending: false }).limit(150)
    if (data) setMessages((data as ChatMessage[]).reverse())
    supabase.rpc('mark_space_read', { p_space: p.space }).then(() => {})
  }, [supabase, p.space])
  const loadMeetings = useCallback(async () => {
    const since = new Date(Date.now() - 12 * 3600000).toISOString()
    const { data } = await supabase.from('meetings').select('id,title,room_code,started_by_membership_id,started_at,ended_at').eq('space_id', p.space).is('ended_at', null).gt('started_at', since).order('started_at', { ascending: false })
    if (data) setMeetings(data as Meeting[])
  }, [supabase, p.space])
  const loadSent = useCallback(async () => {
    const since = new Date(Date.now() - 6 * 3600000).toISOString()
    const { data } = await supabase.from('pings').select('id,space_id,from_membership_id,to_membership_id,message,urgent,status,response,created_at,acknowledged_at').eq('space_id', p.space).eq('from_membership_id', p.me).gt('created_at', since).order('created_at', { ascending: false }).limit(10)
    if (data) setSent(data as PingRow[])
  }, [supabase, p.space, p.me])

  useEffect(() => { const t = setTimeout(() => { loadMessages(); loadMeetings(); loadSent() }, 0); return () => clearTimeout(t) }, [loadMessages, loadMeetings, loadSent])
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [messages.length])

  // Realtime: id-only broadcasts mean "re-read". A slow poll covers a dropped connection.
  useEffect(() => {
    let ch: ReturnType<typeof supabase.channel> | undefined
    let dead = false
    ;(async () => {
      await supabase.realtime.setAuth()
      if (dead) return
      ch = supabase.channel(`org:${p.org}:space:${p.space}`, { config: { private: true } })
        .on('broadcast', { event: 'message' }, () => loadMessages())
        .on('broadcast', { event: 'meeting' }, () => loadMeetings())
        .on('broadcast', { event: 'announcement' }, () => window.dispatchEvent(new Event('wc:refresh')))
        .subscribe()
    })()
    const poll = setInterval(() => { loadMessages(); loadMeetings(); loadSent() }, 20000)
    const onAnswer = () => loadSent()
    window.addEventListener('wc:ping-answer', onAnswer)
    return () => { dead = true; clearInterval(poll); window.removeEventListener('wc:ping-answer', onAnswer); if (ch) supabase.removeChannel(ch) }
  }, [supabase, p.org, p.space, loadMessages, loadMeetings, loadSent])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const body = draft.trim(); if (!body || busy) return
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('send_message', { p_space: p.space, p_body: body })
    setBusy(false)
    if (error) { setErr(spaceError(error)); return }
    setDraft(''); loadMessages()
  }
  async function remove(id: string) {
    const { error } = await supabase.rpc('delete_message', { p_message: id })
    if (error) setErr(spaceError(error)); else loadMessages()
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section aria-label="Chat" className="flex min-h-[28rem] flex-col rounded-xl bg-white shadow">
        <div className="flex-1 space-y-2 overflow-y-auto p-4" style={{ maxHeight: '32rem' }} aria-live="polite">
          {messages.length === 0 && <p className="text-sm text-slate-500">No messages yet. Say hello.</p>}
          {messages.map((m) => {
            const mine = m.sender_membership_id === p.me
            const who = names.get(m.sender_membership_id)
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${mine ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-900'}`}>
                  {!mine && <p className="text-xs font-semibold text-indigo-700">{who?.display_name ?? 'Former member'}{who?.title && <span className="ml-1 font-normal text-slate-500">· {who.title}</span>}</p>}
                  {m.deleted_at ? <p className="italic opacity-70">Message removed</p> : <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                  <p className={`mt-1 text-[11px] ${mine ? 'text-indigo-100' : 'text-slate-500'}`}>
                    {timeAgo(m.created_at)}{m.edited_at && !m.deleted_at && ' · edited'}
                    {!m.deleted_at && (mine || p.canModerate) && <button onClick={() => remove(m.id)} className="ml-2 underline">delete</button>}
                  </p>
                </div>
              </div>
            )
          })}
          <div ref={bottom} />
        </div>
        <form onSubmit={send} className="flex gap-2 border-t border-slate-100 p-3">
          <label className="sr-only" htmlFor="chat-input">Message</label>
          <input id="chat-input" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000} autoComplete="off" placeholder={`Message ${p.spaceName}`} className={input} />
          <button disabled={busy || !draft.trim()} className={btn}>Send</button>
        </form>
        {err && <p role="alert" className="px-4 pb-3 text-sm text-red-700">{err}</p>}
      </section>

      <div className="space-y-4">
        <PingPanel org={p.org} space={p.space} me={p.me} people={p.people} sent={sent} names={names} onSent={loadSent} />
        <MeetingsPanel space={p.space} myName={p.myName} me={p.me} meetings={meetings} names={names} canModerate={p.canModerate} reload={loadMeetings} />
      </div>
    </div>
  )
}

function PingPanel({ space, me, people, sent, names, onSent }: { org: string; space: string; me: string; people: Person[]; sent: PingRow[]; names: Map<string, Person>; onSent: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const others = people.filter((x) => x.membership_id !== me)
  const [to, setTo] = useState<string[]>([])
  const [msg, setMsg] = useState('')
  const [urgent, setUrgent] = useState(true)
  const [state, setState] = useState<{ error?: string; ok?: string }>({})
  const [busy, setBusy] = useState(false)
  const titles = [...new Set(others.map((x) => x.title).filter((x): x is string => !!x))].sort()
  const toggle = (id: string) => setTo((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
  const pickTitle = (t: string) => setTo(others.filter((x) => x.title === t).map((x) => x.membership_id))
  async function send() {
    if (!to.length) { setState({ error: 'Choose who to ping.' }); return }
    setBusy(true); setState({})
    const { error } = await supabase.rpc('send_ping', { p_space: space, p_to: to, p_message: msg.trim() || null, p_urgent: urgent })
    setBusy(false)
    if (error) { setState({ error: spaceError(error) }); return }
    setState({ ok: `Pinged ${to.length} ${to.length === 1 ? 'person' : 'people'}.` }); setMsg(''); onSent()
  }
  return (
    <section aria-label="Ping someone" className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 className="font-semibold">🔔 Ping someone</h2>
      <p className="text-xs text-slate-600">For live problems. It pops up on their screen until they answer.</p>
      {titles.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ping by title">
          {titles.map((t) => <button key={t} type="button" onClick={() => pickTitle(t)} className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100">{t}</button>)}
        </div>
      )}
      <ul className="max-h-40 space-y-1 overflow-y-auto text-sm">
        {others.map((x) => (
          <li key={x.membership_id}>
            <label className="flex items-center gap-2"><input type="checkbox" checked={to.includes(x.membership_id)} onChange={() => toggle(x.membership_id)} />
              <span>{x.display_name}{(x.title || x.craft) && <span className="ml-1 text-xs text-slate-500">· {x.title ?? x.craft}</span>}</span></label>
          </li>
        ))}
        {others.length === 0 && <li className="text-slate-500">Nobody else is in this space yet.</li>}
      </ul>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick messages">
        {QUICK_PINGS.map((q) => <button key={q} type="button" onClick={() => setMsg(q)} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50">{q}</button>)}
      </div>
      <input value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={280} placeholder="Or type what is wrong (optional)" aria-label="Ping message" className={input} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent (loud, red)</label>
      <button disabled={busy} onClick={send} className="w-full rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Send ping</button>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
      {sent.length > 0 && (
        <ul className="space-y-1 border-t border-slate-100 pt-2 text-xs">
          {sent.map((s) => (
            <li key={s.id} className="flex justify-between gap-2">
              <span>{names.get(s.to_membership_id)?.display_name ?? 'Someone'}{s.message && <span className="text-slate-500"> · {s.message}</span>}</span>
              <span className={s.status === 'acknowledged' ? 'font-medium text-emerald-700' : 'text-amber-700'}>{s.status === 'acknowledged' ? PING_REPLY_LABEL[s.response ?? 'on_it'] : 'Waiting…'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function MeetingsPanel({ space, me, myName, meetings, names, canModerate, reload }: { space: string; me: string; myName: string; meetings: Meeting[]; names: Map<string, Person>; canModerate: boolean; reload: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [title, setTitle] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function start(audioOnly: boolean) {
    setBusy(true); setErr('')
    const { data, error } = await supabase.rpc('start_meeting', { p_space: space, p_title: title.trim() || null })
    setBusy(false)
    if (error) { setErr(spaceError(error)); return }
    setTitle(''); await reload()
    const { data: m } = await supabase.from('meetings').select('room_code').eq('id', data as string).single()
    if (m) window.open(meetingUrl((m as { room_code: string }).room_code, myName, audioOnly), '_blank', 'noopener')
  }
  async function end(id: string) {
    const { error } = await supabase.rpc('end_meeting', { p_meeting: id })
    if (error) setErr(spaceError(error)); else reload()
  }
  return (
    <section aria-label="Meetings" className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 className="font-semibold">🎙️ Meetings</h2>
      <p className="text-xs text-slate-600">Start a quick voice or video meeting for this group. Other groups can have their own at the same time.</p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder="Meeting name (optional)" aria-label="Meeting name" className={input} />
      <div className="flex gap-2">
        <button disabled={busy} onClick={() => start(true)} className={btn}>Start voice</button>
        <button disabled={busy} onClick={() => start(false)} className={ghost}>Start video</button>
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {meetings.length === 0 ? <p className="text-sm text-slate-500">No meeting running.</p> : (
        <ul className="space-y-2">
          {meetings.map((m) => (
            <li key={m.id} className="rounded border border-emerald-200 bg-emerald-50 p-2 text-sm">
              <p className="font-medium">{m.title}</p>
              <p className="text-xs text-slate-600">Started {timeAgo(m.started_at)}{m.started_by_membership_id && <> by {names.get(m.started_by_membership_id)?.display_name ?? 'someone'}</>}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a href={meetingUrl(m.room_code, myName, true)} target="_blank" rel="noopener noreferrer" className={btn}>Join voice</a>
                <a href={meetingUrl(m.room_code, myName, false)} target="_blank" rel="noopener noreferrer" className={ghost}>Join video</a>
                {(m.started_by_membership_id === me || canModerate) && <button onClick={() => end(m.id)} className={ghost}>End</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
