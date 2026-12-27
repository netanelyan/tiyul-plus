-- ============================================================
--  tiyul+ - the visit counter behind the admin page
--  Safe to run twice. The site works before it has run: nothing is
--  counted, and the admin card says so.
-- ============================================================
--
--  **Daily totals, never a row per visit.** The only thing written here is
--  "on this day, this page was opened N times". There is no address, no
--  browser, no account, no trip and no time of day, so no row can be traced
--  to a person. Telling two visitors apart happens in the memory of the web
--  server (src/lib/server/visits.ts) and never reaches the database.
--
--  A sibling of app_events and not more kinds inside it: pages and sources
--  need a name next to the kind, and the growth card reads the whole of
--  app_events under PostgREST's 1,000-row ceiling.
--
--  kind            name
--  visitor         all              people who arrived that day
--  page_view       all              pages opened
--  trip_started    all              of the visitors, who began planning
--  trip_built      all              of the visitors, who ended up with a trip
--  login_opened    all              of the visitors, who opened the sign-up window
--  page            /destinations/x  page views of one page
--  source          google           visitors who came from there
--
--  Kept: the totals stay. The page and source rows are deleted after 90 days
--  by the web server.

create table if not exists public.site_visits (
  day   date not null,
  kind  text not null,
  name  text not null default 'all',
  count integer not null default 0,
  primary key (day, kind, name)
);

-- ---------- Counting ----------
--  Everything is checked again here although the route already did: this is
--  the layer that decides how large the table can get. The kinds are a closed
--  list, a day can only be today or its neighbours, a name has a fixed shape,
--  and a day holds at most 600 pages and 40 sources. Whatever is over the
--  ceiling is added to the row 'other'.
create or replace function public.bump_visit(
  p_day date,
  p_kinds text[],
  p_page text default null,
  p_source text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  k text;
  n text;
  cap integer;
begin
  if p_day is null or abs(p_day - (now() at time zone 'utc')::date) > 1 then
    return;
  end if;

  -- One fixed order, so two visits at the same moment cannot deadlock
  for k in
    select distinct x from unnest(p_kinds) as x
    where x in ('visitor', 'page_view', 'trip_started', 'trip_built', 'login_opened')
    order by x
  loop
    insert into public.site_visits as v (day, kind, name, count)
    values (p_day, k, 'all', 1)
    on conflict (day, kind, name) do update set count = v.count + 1;
  end loop;

  foreach k in array array['page', 'source'] loop
    n := case k when 'page' then p_page else p_source end;
    cap := case k when 'page' then 600 else 40 end;
    if n is null then
      continue;
    end if;
    if n !~ '^[a-z0-9/_-]{1,80}$' then
      n := 'other';
    end if;
    if not exists (select 1 from public.site_visits s where s.day = p_day and s.kind = k and s.name = n)
       and (select count(*) from public.site_visits s where s.day = p_day and s.kind = k) >= cap then
      n := 'other';
    end if;
    insert into public.site_visits as v (day, kind, name, count)
    values (p_day, k, n, 1)
    on conflict (day, kind, name) do update set count = v.count + 1;
  end loop;
end;
$$;

-- ---------- Reading ----------
--  Pages and sources for the admin card: today, 7 days and 28 days, summed
--  here so the page does not have to read thousands of rows.
create or replace function public.visit_breakdown(p_today date)
returns table (kind text, name text, d1 bigint, d7 bigint, d28 bigint)
language sql
stable
security definer
set search_path = public
as $$
  select
    v.kind,
    v.name,
    coalesce(sum(v.count) filter (where v.day >= p_today), 0) as d1,
    coalesce(sum(v.count) filter (where v.day > p_today - 7), 0) as d7,
    sum(v.count) as d28
  from public.site_visits v
  where v.kind in ('page', 'source') and v.day > p_today - 28
  group by v.kind, v.name
  order by d28 desc, v.name
  limit 900;
$$;

-- ---------- Access ----------
--  RLS on with no policy, and nothing for a visitor's roles: the server's
--  service role is the only one that reads or writes. PUBLIC is named because
--  a new function is executable by PUBLIC (see supabase-rpc-grants-fix.sql).
alter table public.site_visits enable row level security;
revoke all on table public.site_visits from public, anon, authenticated;
grant select, delete on table public.site_visits to service_role;

revoke all on function public.bump_visit(date, text[], text, text) from public, anon, authenticated;
grant execute on function public.bump_visit(date, text[], text, text) to service_role;
revoke all on function public.visit_breakdown(date) from public, anon, authenticated;
grant execute on function public.visit_breakdown(date) to service_role;

-- PostgREST learns about the new table and functions without a restart.
notify pgrst, 'reload schema';
