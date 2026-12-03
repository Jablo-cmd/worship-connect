// Shows the platform support address when NEXT_PUBLIC_SUPPORT_EMAIL is set (inlined at build time). Renders nothing otherwise.
export function SupportContact() {
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  return (
    <p className="text-sm text-slate-500">
      Need help? <a className="text-indigo-700 underline" href={`mailto:${email}`}>{email}</a>
    </p>
  )
}
