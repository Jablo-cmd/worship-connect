import { getWorkspace } from '@/lib/workspace'
import { PageHero, HeroLink, HeroChip } from '@/components/page-hero'
import { Inbox } from './inbox'
import type { NotificationRow } from '@/lib/notifications'

/** My notifications. Row-level security returns only rows addressed to me; the database counts and orders them. */
export default async function NotificationsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const { data } = await supabase.from('notifications').select('id,kind,title,body,rehearsal_id,announcement_id,created_at,read_at')
    .eq('organisation_id', ws.organisation_id).order('created_at', { ascending: false }).limit(100)
  return (
    <div className="space-y-4">
      <PageHero compact tone="sky" icon="bell" title="Notifications" text="New rehearsals, changes and cancellations, all in one place." />
      <Inbox slug={slug} rows={(data ?? []) as NotificationRow[]} />
    </div>
  )
}
