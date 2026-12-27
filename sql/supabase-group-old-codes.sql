-- ============================================================
--  tiyul+ - invite links that were replaced by a stronger one
--  Safe to run twice. Run it BEFORE deploying the code that uses it.
--  Prerequisite: supabase-group-trips.sql.
-- ============================================================
--
--  Invite codes used to be 10 characters from a predictable random source. When
--  an organizer extends such a link, the trip gets a new, stronger code instead
--  of a longer life for the old one. The friends who already joined still have
--  the old link in their chats, and this table is what keeps it opening the trip
--  FOR THEM. A code listed here never lets anybody new in: the server treats it
--  as expired for everyone who is not already in trip_group_members.
--
--  Until this file has run, replacing an old code is refused while the trip has
--  members (they would lose access). Extending a new-style link needs nothing.
--
--  Same security shape as the other group tables: RLS on with no policy, nothing
--  for anon or authenticated, the server's service role is the only reader.

create table if not exists public.trip_group_old_codes (
  code        text primary key,
  owner_id    uuid not null,
  trip_id     text not null,
  retired_at  timestamptz not null default now()
);

alter table public.trip_group_old_codes enable row level security;
revoke all on table public.trip_group_old_codes from anon, authenticated;
grant select, insert on public.trip_group_old_codes to service_role;

-- PostgREST learns about the new table without a restart.
notify pgrst, 'reload schema';
