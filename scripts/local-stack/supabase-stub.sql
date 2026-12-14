-- Minimal stand-in for the parts of Supabase that the migrations touch (roles, auth, storage, realtime, extensions, cron).
-- FOR LOCAL VERIFICATION ONLY. The release gate is `supabase start` + `supabase db reset` + `supabase test db` (.github/workflows/database.yml).
-- Differences that matter: no real GoTrue, Storage API, Realtime or pg_cron; storage.objects is a plain table with RLS enabled.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login noinherit password 'authenticator'; grant anon, authenticated, service_role to authenticator;
create schema if not exists extensions; create schema auth; create schema storage; create schema realtime; create schema cron;
create extension btree_gist with schema extensions; create extension citext with schema extensions; create extension pg_trgm with schema extensions; create extension pgcrypto with schema extensions;
create extension pgtap with schema extensions;
grant usage on schema extensions, auth, storage, realtime to anon, authenticated, service_role;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, raw_user_meta_data jsonb default '{}'::jsonb, raw_app_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now(), email_confirmed_at timestamptz default now(), phone text, last_sign_in_at timestamptz, aud text default 'authenticated', role text default 'authenticated', instance_id uuid, confirmation_token text, recovery_token text, email_change_token_new text, email_change text);
create table auth.identities (id uuid primary key default gen_random_uuid(), provider_id text, user_id uuid, identity_data jsonb, provider text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')) $$;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)] $$;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
create table realtime.messages (id uuid primary key default gen_random_uuid(), topic text, extension text, payload jsonb, event text, private boolean default false, inserted_at timestamptz default now());
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as 'select';
grant all on realtime.messages to authenticated, service_role;
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as 'select 1::bigint';
-- Supabase gives the API roles default access to everything created in public; the migrations then revoke what must not stay open.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema extensions grant all on functions to anon, authenticated, service_role;
