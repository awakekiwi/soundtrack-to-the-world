-- Soundtrack to the World: friends
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Safe to run more than once.
--
-- How it works:
--  * Everyone signed in gets a profile with a display name and a private
--    invite code. There's no search or public directory: you can only be
--    added by someone you've sent your invite link to.
--  * Friendships are mutual (opening someone's link makes you friends both ways).
--  * What you're listening to is shared ONLY if you switch "Share what I'm
--    playing" on, and only with your friends.
--  * All reads and writes go through the functions below, which check who's
--    asking, so nobody can read anyone else's data directly.

create table if not exists public.profiles (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null default 'Listener',
  invite_code   text not null unique,
  share_playing boolean not null default false,
  created_at    timestamptz not null default now()
);

create table if not exists public.friendships (
  a          uuid not null references auth.users (id) on delete cascade,
  b          uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)            -- each pair stored once, smallest id first
);

create table if not exists public.now_playing (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  station    jsonb,        -- { id, name, lat, lon, family, country } or null when stopped
  updated_at timestamptz not null default now()
);

alter table public.profiles    enable row level security;
alter table public.friendships enable row level security;
alter table public.now_playing enable row level security;

-- Your own profile: read it and change your name / sharing switch
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select using (auth.uid() = user_id);
drop policy if exists "change own profile" on public.profiles;
create policy "change own profile" on public.profiles for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Your own now-playing row
drop policy if exists "read own playing" on public.now_playing;
create policy "read own playing" on public.now_playing for select using (auth.uid() = user_id);
drop policy if exists "add own playing" on public.now_playing;
create policy "add own playing" on public.now_playing for insert with check (auth.uid() = user_id);
drop policy if exists "change own playing" on public.now_playing;
create policy "change own playing" on public.now_playing for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Friendships you're part of (removing one: either side may)
drop policy if exists "read own friendships" on public.friendships;
create policy "read own friendships" on public.friendships for select
  using (auth.uid() = a or auth.uid() = b);
drop policy if exists "remove own friendships" on public.friendships;
create policy "remove own friendships" on public.friendships for delete
  using (auth.uid() = a or auth.uid() = b);

-- Make (or fetch) your profile. Called when you sign in.
create or replace function public.ensure_profile(p_name text)
returns public.profiles
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  rec public.profiles;
begin
  if me is null then raise exception 'not signed in'; end if;
  select * into rec from public.profiles where user_id = me;
  if found then return rec; end if;
  insert into public.profiles (user_id, display_name, invite_code)
  values (
    me,
    left(coalesce(nullif(trim(p_name), ''), 'Listener'), 40),
    -- 8 letters and digits, without look-alikes (0/O, 1/l/I)
    (select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + floor(random() * 31)::int, 1), '')
       from generate_series(1, 8))
  )
  returning * into rec;
  return rec;
end $$;

-- Open a friend's invite link: become friends both ways. Returns their name.
create or replace function public.add_friend(p_code text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them public.profiles;
begin
  if me is null then raise exception 'not signed in'; end if;
  select * into them from public.profiles where invite_code = lower(trim(p_code));
  if not found then raise exception 'That invite link isn''t valid any more'; end if;
  if them.user_id = me then raise exception 'That''s your own invite link'; end if;
  insert into public.friendships (a, b)
  values (least(me, them.user_id), greatest(me, them.user_id))
  on conflict do nothing;
  return them.display_name;
end $$;

-- Your friends, and what they're playing (only if they share it and have
-- been playing in the last 10 minutes)
create or replace function public.my_friends()
returns table (user_id uuid, display_name text, station jsonb, updated_at timestamptz)
language sql security definer set search_path = public stable as $$
  select p.user_id, p.display_name,
         case when p.share_playing and np.updated_at > now() - interval '10 minutes' then np.station end,
         case when p.share_playing then np.updated_at end
  from public.friendships f
  join public.profiles p on p.user_id = case when f.a = auth.uid() then f.b else f.a end
  left join public.now_playing np on np.user_id = p.user_id
  where auth.uid() is not null and (f.a = auth.uid() or f.b = auth.uid())
  order by p.display_name;
$$;

-- Make a fresh invite link (the old one stops working)
create or replace function public.new_invite_code()
returns text
language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  code := (select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + floor(random() * 31)::int, 1), '')
             from generate_series(1, 8));
  update public.profiles set invite_code = code where user_id = auth.uid();
  return code;
end $$;

revoke all on function public.ensure_profile(text) from public, anon;
revoke all on function public.add_friend(text) from public, anon;
revoke all on function public.my_friends() from public, anon;
revoke all on function public.new_invite_code() from public, anon;
grant execute on function public.ensure_profile(text) to authenticated;
grant execute on function public.add_friend(text) to authenticated;
grant execute on function public.my_friends() to authenticated;
grant execute on function public.new_invite_code() to authenticated;
