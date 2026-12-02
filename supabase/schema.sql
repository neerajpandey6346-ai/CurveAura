-- CurveAura schema. Run once in the Supabase SQL editor (or `supabase db push`).
--
-- Security model: the browser only ever reads through the API routes. The
-- server authenticates the user from the session cookie and then writes with
-- the secret (service-role) key. Row-level security is still enabled with
-- owner-only SELECT policies as a second line of defence, and no client-side
-- write policies exist, so a leaked publishable key cannot modify anything.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  photo_path text,
  height_cm integer check (height_cm between 120 and 220),
  style_profile jsonb,
  preferences jsonb not null default '{}'::jsonb,
  consent_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.garments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  image_path text not null,
  category text check (category in ('top', 'bottom', 'one_piece', 'outerwear', 'footwear', 'accessory')),
  attributes jsonb,
  user_edited boolean not null default false,
  status text not null default 'processing' check (status in ('processing', 'ready', 'rejected')),
  created_at timestamptz not null default now()
);
create index if not exists garments_user_idx on public.garments (user_id, created_at desc);

create table if not exists public.recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  occasion text not null,
  weather text,
  constraints jsonb not null default '{}'::jsonb,
  result jsonb not null,
  model text,
  created_at timestamptz not null default now()
);
create index if not exists recommendations_user_idx on public.recommendations (user_id, created_at desc);

create table if not exists public.outfit_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  recommendation_id uuid not null references public.recommendations (id) on delete cascade,
  rank integer not null,
  item_ids text[] not null,
  action text not null check (action in ('like', 'dislike', 'save', 'worn')),
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists outfit_feedback_user_idx on public.outfit_feedback (user_id, created_at desc);
create index if not exists outfit_feedback_rec_idx on public.outfit_feedback (recommendation_id);

create table if not exists public.usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null default current_date,
  outfit_requests integer not null default 0,
  tag_requests integer not null default 0,
  tryon_requests integer not null default 0,
  primary key (user_id, date)
);

create table if not exists public.tryon_images (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  recommendation_id uuid references public.recommendations (id) on delete set null,
  rank integer,
  garment_ids text[] not null,
  image_path text,
  provider text,
  status text not null default 'processing' check (status in ('processing', 'ready', 'failed')),
  error text,
  created_at timestamptz not null default now()
);
create index if not exists tryon_user_idx on public.tryon_images (user_id, created_at desc);

-- Row-level security: owners may read their own rows; nobody writes from the client.
alter table public.profiles enable row level security;
alter table public.garments enable row level security;
alter table public.recommendations enable row level security;
alter table public.outfit_feedback enable row level security;
alter table public.usage enable row level security;
alter table public.tryon_images enable row level security;

drop policy if exists "own rows" on public.profiles;
drop policy if exists "own rows" on public.garments;
drop policy if exists "own rows" on public.recommendations;
drop policy if exists "own rows" on public.outfit_feedback;
drop policy if exists "own rows" on public.usage;
drop policy if exists "own rows" on public.tryon_images;

create policy "own rows" on public.profiles for select using ((select auth.uid()) = user_id);
create policy "own rows" on public.garments for select using ((select auth.uid()) = user_id);
create policy "own rows" on public.recommendations for select using ((select auth.uid()) = user_id);
create policy "own rows" on public.outfit_feedback for select using ((select auth.uid()) = user_id);
create policy "own rows" on public.usage for select using ((select auth.uid()) = user_id);
create policy "own rows" on public.tryon_images for select using ((select auth.uid()) = user_id);

-- Atomic daily usage counter. Only the server (secret key) may call it.
create or replace function public.increment_usage(p_user uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.usage (user_id, date, outfit_requests, tag_requests, tryon_requests)
  values (
    p_user, current_date,
    (p_kind = 'outfit')::int, (p_kind = 'tag')::int, (p_kind = 'tryon')::int
  )
  on conflict (user_id, date) do update set
    outfit_requests = public.usage.outfit_requests + (p_kind = 'outfit')::int,
    tag_requests = public.usage.tag_requests + (p_kind = 'tag')::int,
    tryon_requests = public.usage.tryon_requests + (p_kind = 'tryon')::int;
end;
$$;
revoke execute on function public.increment_usage(uuid, text) from public, anon, authenticated;

-- Table privileges. Newer Supabase projects do not grant these automatically
-- for tables created in the SQL editor. The server (secret key) gets full
-- access; signed-in users get read-only access, still limited by the RLS
-- policies above; anonymous visitors get nothing.
grant usage on schema public to service_role, authenticated;
grant all on table
  public.profiles, public.garments, public.recommendations,
  public.outfit_feedback, public.usage, public.tryon_images
  to service_role;
grant select on table
  public.profiles, public.garments, public.recommendations,
  public.outfit_feedback, public.usage, public.tryon_images
  to authenticated;
revoke all on table
  public.profiles, public.garments, public.recommendations,
  public.outfit_feedback, public.usage, public.tryon_images
  from anon;
grant execute on function public.increment_usage(uuid, text) to service_role;

-- One private bucket for every image. Files live under `<user id>/...` and are
-- only served through short-lived signed URLs created by the server.
insert into storage.buckets (id, name, public, file_size_limit)
values ('user-media', 'user-media', false, 10485760)
on conflict (id) do update set public = false;
