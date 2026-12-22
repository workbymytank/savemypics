-- รันแล้วบนโปรเจกต์ fgxcridhjczuauutvyqn (เก็บไว้อ้างอิง)
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{1,40}$'),
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  event_slug text not null references public.events(slug) on delete cascade,
  drive_file_id text not null unique,
  file_name text not null,
  uploader text,
  owner_hash text,
  created_at timestamptz not null default now()
);
create index if not exists photos_event_created_idx on public.photos (event_slug, created_at desc);
alter table public.events enable row level security;
alter table public.photos enable row level security;
drop policy if exists "anon reads active events" on public.events;
create policy "anon reads active events" on public.events for select to anon using (active);
grant select on public.events to anon, service_role;
grant select, insert, delete on public.photos to service_role;

create or replace function public.event_photo_count(p_slug text)
returns integer language sql stable security definer set search_path = ''
as $$ select count(*)::int from public.photos where event_slug = p_slug; $$;

create or replace function public.list_photos(
  p_slug text, p_limit integer default 48, p_before timestamptz default null,
  p_token text default null, p_mine boolean default false)
returns table (drive_file_id text, uploader text, created_at timestamptz, mine boolean)
language sql stable security definer set search_path = ''
as $$
  select p.drive_file_id, p.uploader, p.created_at,
         coalesce(p.owner_hash = encode(sha256(convert_to(p_token,'UTF8')),'hex'), false)
  from public.photos p
  where p.event_slug = p_slug
    and (p_before is null or p.created_at < p_before)
    and (not p_mine or p.owner_hash = encode(sha256(convert_to(p_token,'UTF8')),'hex'))
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit,48),1),100);
$$;

revoke all on function public.event_photo_count(text) from public;
revoke all on function public.list_photos(text,integer,timestamptz,text,boolean) from public;
grant execute on function public.event_photo_count(text) to anon, authenticated;
grant execute on function public.list_photos(text,integer,timestamptz,text,boolean) to anon, authenticated;

insert into public.events (slug, name) values ('main', 'ภาพถ่ายประจำวัน') on conflict (slug) do nothing;
