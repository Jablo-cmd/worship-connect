// Local stand-in for the Supabase HTTP API, used ONLY to run the real Next.js app on a developer machine or CI box without Docker.
//   /rest/v1/*     -> a real PostgREST process talking to the local Postgres that has every migration applied (real RLS, real RPCs)
//   /auth/v1/*     -> minimal sign-in (checks the seeded password hash in auth.users) and "who am I"; tokens are HS256 JWTs PostgREST accepts
//   /storage/v1/*  -> minimal Storage: uploads/downloads/signed URLs on disk. Authorisation runs the REAL storage.objects RLS policies as the
//                     caller; the bucket's size and type limits are enforced from storage.buckets. Metadata is written the way Storage does.
// It is NOT Supabase: no GoTrue, no real Storage service, no Realtime. Differences are listed in the verification report.
import { createServer, request as httpRequest } from 'node:http'
import { createHmac, randomUUID, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'

const { PORT = '54321', REST_PORT = '3001', PGPORT = '5498', JWT_SECRET, FILES = '/var/tmp/wc-files' } = process.env
const b64 = (b) => Buffer.from(b).toString('base64url')
export const sign = (claims, secret = JWT_SECRET) => { const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), p = b64(JSON.stringify(claims)); return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}` }
const decode = (t) => { try { const [h, p, s] = t.split('.'); if (createHmac('sha256', JWT_SECRET).update(`${h}.${p}`).digest('base64url') !== s) return null; const c = JSON.parse(Buffer.from(p, 'base64url')); return c.exp && c.exp < Date.now() / 1000 ? null : c } catch { return null } }

function psql(sql, vars = {}) {
  return new Promise((res, rej) => {
    const args = ['-h', '/tmp', '-p', PGPORT, '-U', 'postgres', '-d', 'wc', '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`])]
    const p = spawn('psql', args); let out = '', err = ''
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d)); p.on('close', (c) => (c ? rej(new Error(err.trim())) : res(out.trim())))
    p.stdin.end(sql)
  })
}
const asUser = (claims, body) => `begin; set local role authenticated; select set_config('request.jwt.claims', :'claims', true); ${body} commit;`
const user = (c) => ({ id: c.sub, aud: 'authenticated', role: 'authenticated', email: c.email, app_metadata: { provider: 'email' }, user_metadata: {}, factors: [], identities: [], created_at: '2026-01-01T00:00:00Z' })
const session = (u) => {
  const now = Math.floor(Date.now() / 1000), claims = { sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', aal: 'aal1', iat: now, exp: now + 7 * 86400, session_id: randomUUID() }
  return { access_token: sign(claims), refresh_token: randomBytes(8).toString('hex'), token_type: 'bearer', expires_in: 7 * 86400, expires_at: claims.exp, user: user({ sub: u.id, email: u.email }) }
}
const recoverRequests = []; const refreshTokens = new Map(); const signed = new Map()

const cors = (req, res) => {
  res.setHeader('access-control-allow-origin', req.headers.origin ?? '*'); res.setHeader('access-control-allow-headers', req.headers['access-control-request-headers'] ?? '*')
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS'); res.setHeader('access-control-expose-headers', 'content-range,content-length,content-type,accept-ranges'); res.setHeader('vary', 'origin')
}
const json = (res, code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)) }
const body = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))) })
const bearer = (req) => decode((req.headers.authorization ?? '').replace(/^Bearer /i, ''))
const sErr = (res, code, message) => json(res, code, { statusCode: String(code), error: code === 403 ? 'Unauthorized' : code === 404 ? 'not_found' : 'error', message })

function multipartFile(buf, ctype) {
  const boundary = '--' + /boundary=(?:"([^"]+)"|([^;]+))/.exec(ctype)?.slice(1).find(Boolean); let best = null, pos = 0
  for (;;) {
    const s = buf.indexOf(boundary, pos); if (s < 0) break
    const next = buf.indexOf(boundary, s + boundary.length); if (next < 0) break
    const part = buf.subarray(s + boundary.length + 2, next - 2), split = part.indexOf('\r\n\r\n'), head = part.subarray(0, split).toString()
    if (/filename=/.test(head) || /content-type/i.test(head)) best = { head, data: part.subarray(split + 4) }
    pos = next
  }
  return best
}
const serve = (req, res, file, mime) => {
  const data = readFileSync(file); res.setHeader('content-type', mime); res.setHeader('accept-ranges', 'bytes')
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
  if (m) { const a = +m[1], b = Math.min(m[2] ? +m[2] : data.length - 1, data.length - 1); res.statusCode = 206; res.setHeader('content-range', `bytes ${a}-${b}/${data.length}`); res.setHeader('content-length', b - a + 1); return res.end(data.subarray(a, b + 1)) }
  res.setHeader('content-length', data.length); res.end(data)
}

createServer(async (req, res) => {
  cors(req, res); if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end() }
  const url = new URL(req.url, 'http://x'), p = url.pathname
  try {
    if (p.startsWith('/rest/v1/')) {
      const up = httpRequest({ host: '127.0.0.1', port: REST_PORT, method: req.method, path: p.slice(8) + url.search, headers: { ...req.headers, host: `127.0.0.1:${REST_PORT}` } }, (r) => { res.writeHead(r.statusCode, { ...r.headers, ...Object.fromEntries(Object.entries(res.getHeaders())) }); r.pipe(res) })
      up.on('error', () => json(res, 502, { message: 'postgrest unavailable' })); return req.pipe(up)
    }
    if (p === '/auth/v1/token') {
      const b = JSON.parse((await body(req)).toString() || '{}'), g = url.searchParams.get('grant_type')
      if (g === 'password') {
        const row = await psql(`select id || '|' || email from auth.users where email = lower(:'e') and encrypted_password = extensions.crypt(:'p', encrypted_password)`, { e: b.email ?? '', p: b.password ?? '' })
        if (!row) return json(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' })
        const [id, email] = row.split('|'); const s = session({ id, email }); refreshTokens.set(s.refresh_token, { id, email }); return json(res, 200, s)
      }
      if (g === 'refresh_token') { const u = refreshTokens.get(b.refresh_token); if (!u) return json(res, 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' }); const s = session(u); refreshTokens.set(s.refresh_token, u); return json(res, 200, s) }
      return json(res, 400, { error: 'unsupported_grant_type' })
    }
    if (p === '/auth/v1/signup') {   // stand-in for GoTrue sign-up: creates the account with the metadata the form sent, and signs it in (no e-mail confirmation locally)
      const b = JSON.parse((await body(req)).toString() || '{}')
      const id = await psql(`insert into auth.users (email, encrypted_password, raw_user_meta_data) values (lower(:'e'), extensions.crypt(:'p', extensions.gen_salt('bf')), :'m'::jsonb) returning id`, { e: b.email ?? '', p: b.password ?? '', m: JSON.stringify(b.data ?? {}) })
      const s = session({ id, email: String(b.email).toLowerCase() }); refreshTokens.set(s.refresh_token, { id, email: String(b.email).toLowerCase() }); return json(res, 200, s)
    }
    if (p === '/auth/v1/recover') { recoverRequests.push(JSON.parse((await body(req)).toString() || '{}').email); return json(res, 200, {}) }   // stand-in: records the request, sends nothing
    if (p === '/auth/v1/user' && req.method === 'PUT') {
      const c = bearer(req); if (!c?.sub) return json(res, 401, { code: 401, msg: 'invalid JWT', error_code: 'bad_jwt' })
      const b = JSON.parse((await body(req)).toString() || '{}')
      if (b.password) { if (String(b.password).length < 8) return json(res, 422, { code: 422, error_code: 'weak_password', msg: 'Password should be at least 8 characters.' })
        await psql(`update auth.users set encrypted_password = extensions.crypt(:'p', extensions.gen_salt('bf')) where id = :'i'`, { p: b.password, i: c.sub }) }
      return json(res, 200, user(c))
    }
    if (p === '/auth/v1/_recoveries') return json(res, 200, recoverRequests)
    if (p === '/auth/v1/user') { const c = bearer(req); return c?.sub ? json(res, 200, user(c)) : json(res, 401, { code: 401, msg: 'invalid JWT', error_code: 'bad_jwt' }) }
    if (p === '/auth/v1/logout') { res.statusCode = 204; return res.end() }

    const dm = /^\/storage\/v1\/object\/([^/]+)$/.exec(p)
    if (dm && req.method === 'DELETE') {   // Storage "remove": body {prefixes:[...]}. Only the service role can delete (there is no delete policy for users, as in production).
      const c = bearer(req), bucket = dm[1]; if (!c) return sErr(res, 401, 'Unauthorized')
      const prefixes = JSON.parse((await body(req)).toString() || '{}').prefixes ?? [], removed = []
      if (c.role === 'service_role') for (const name of prefixes) {
        const n = await psql(`with d as (delete from storage.objects where bucket_id = :'bucket' and name = :'name' returning 1) select count(*) from d`, { bucket, name })
        if (n.split('\n').filter(Boolean).at(-1) === '1') { rmSync(join(FILES, bucket, name), { force: true }); removed.push({ bucket_id: bucket, name }) }
      }
      return json(res, 200, removed)
    }
    const sm = /^\/storage\/v1\/object\/(?:(authenticated|sign)\/)?([^/]+)\/(.+)$/.exec(p)
    if (sm) {
      const [, kind, bucket, rawName] = sm, name = decodeURIComponent(rawName), c = bearer(req), claims = c ? JSON.stringify(c) : null
      const objectFile = join(FILES, bucket, name)
      const service = c?.role === 'service_role'   // the real Storage lets the service role past RLS
      if (req.method === 'POST' && kind === 'sign') {
        if (!claims) return sErr(res, 401, 'Unauthorized')
        const ok = service ? '1' : await psql(asUser(claims, `select count(*) from storage.objects where bucket_id = :'bucket' and name = :'name';`), { claims, bucket, name }).then((o) => o.split('\n').filter(Boolean).at(-1)).catch(() => '0')
        if (ok === '0' || !existsSync(objectFile)) return sErr(res, 404, 'Object not found')
        const t = randomBytes(12).toString('hex'); signed.set(t, { bucket, name, exp: Date.now() + 600_000 }); return json(res, 200, { signedURL: `/object/sign/${bucket}/${encodeURI(name)}?token=${t}` })
      }
      if (req.method === 'GET' && kind === 'sign') {
        const s = signed.get(url.searchParams.get('token')); if (!s || s.exp < Date.now() || s.bucket !== bucket || s.name !== name) return sErr(res, 400, 'Invalid token')
        return serve(req, res, objectFile, 'application/octet-stream')
      }
      if (req.method === 'GET' && (kind === 'authenticated' || !kind)) {
        if (!claims) return sErr(res, 401, 'Unauthorized')
        const out = service ? '1|' : await psql(asUser(claims, `select count(*), max(metadata->>'mimetype') from storage.objects where bucket_id = :'bucket' and name = :'name';`), { claims, bucket, name }).catch(() => '')
        const line = out.split('\n').find((l) => /^\d+\|/.test(l)) ?? '0|'
        if (line.startsWith('0|') || !existsSync(objectFile)) return sErr(res, 404, 'Object not found')
        return serve(req, res, objectFile, line.split('|')[1] || 'application/octet-stream')
      }
      if (req.method === 'POST' && !kind) {
        if (!claims) return sErr(res, 401, 'Unauthorized')
        const raw = await body(req), file = multipartFile(raw, req.headers['content-type'] ?? ''); if (!file) return sErr(res, 400, 'no file')
        const mime = /content-type:\s*([^\r\n]+)/i.exec(file.head)?.[1]?.trim() ?? 'application/octet-stream'
        const lim = await psql(`select coalesce(file_size_limit, 0) || '|' || coalesce(array_to_string(allowed_mime_types, ','), '') from storage.buckets where id = :'bucket'`, { bucket })
        if (!lim) return sErr(res, 404, 'Bucket not found'); const [max, allowed] = lim.split('|')
        if (+max && file.data.length > +max) return json(res, 413, { statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' })
        if (allowed && !allowed.split(',').includes(mime)) return json(res, 415, { statusCode: '415', error: 'invalid_mime_type', message: `mime type ${mime} is not supported` })
        try { await psql(asUser(claims, `insert into storage.objects (bucket_id, name, owner) values (:'bucket', :'name', auth.uid());`), { claims, bucket, name }) }
        catch (e) { return sErr(res, 403, /duplicate/.test(e.message) ? 'The resource already exists' : 'new row violates row-level security policy') }
        mkdirSync(dirname(objectFile), { recursive: true }); writeFileSync(objectFile, file.data)
        await psql(`update storage.objects set metadata = jsonb_build_object('size', :'size'::bigint, 'mimetype', :'mime'::text, 'eTag', 'x') where bucket_id = :'bucket' and name = :'name'`, { bucket, name, size: String(file.data.length), mime })
        return json(res, 200, { Id: randomUUID(), Key: `${bucket}/${name}` })
      }
    }
    json(res, 404, { message: 'not implemented by the local gateway: ' + req.method + ' ' + p })
  } catch (e) { json(res, 500, { message: String(e.message ?? e) }) }
}).listen(+PORT, '127.0.0.1', () => console.log('gateway on', PORT))
