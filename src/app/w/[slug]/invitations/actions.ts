'use server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { friendlyError, getWorkspace } from '@/lib/workspace'
import { parseScope } from '@/lib/scopes'

export type InviteResult = { error?: string; token?: string; email?: string }
type Issued = { invitation_id: string; token: string; expires_at: string }

/** The raw token is returned ONCE by the database; we hand it to the inviter to share (no e-mail delivery yet). */
export async function createInvite(slug: string, _prev: InviteResult | undefined, form: FormData): Promise<InviteResult> {
  const email = String(form.get('email') ?? '').trim()
  const role = String(form.get('role') ?? '') || null
  const message = String(form.get('message') ?? '').trim() || null
  if (!email) return { error: 'Enter an email address.' }
  const scope = parseScope(String(form.get('scope') || 'organisation'))
  if (!scope) return { error: 'Choose where the role applies.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('create_invitation', { p_org: ws.organisation_id, p_email: email, p_role: role, p_scope_type: scope.type, p_scope_id: scope.id, p_message: message })
  if (error) return { error: friendlyError(error) }
  revalidatePath(`/w/${slug}/invitations`)
  return { token: (data as Issued[])[0].token, email }
}

export async function resendInvite(slug: string, invitation: string): Promise<InviteResult> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('resend_invitation', { p_invitation: invitation })
  if (error) return { error: friendlyError(error) }
  revalidatePath(`/w/${slug}/invitations`)
  return { token: (data as Issued[])[0].token }
}

export async function revokeInvite(slug: string, invitation: string): Promise<InviteResult> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('revoke_invitation', { p_invitation: invitation })
  if (error) return { error: friendlyError(error) }
  revalidatePath(`/w/${slug}/invitations`)
  return {}
}
