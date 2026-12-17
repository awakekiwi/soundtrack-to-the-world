-- Delete my account: run this once in Supabase → SQL Editor.
--
-- Lets a signed-in person delete their own account from inside the app.
-- Everything tied to the account (synced favourites, profile, friendships,
-- now playing, Pro record) goes with it, because those tables all say
-- "on delete cascade". Stations and settings stored on the device stay.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
