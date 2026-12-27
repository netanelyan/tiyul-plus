-- ============================================================
--  tiyul+ - a pass changes the plan exactly once
--  Run BEFORE the deploy. Safe to run twice.
-- ============================================================
--
--  What this file does: adds one function, public.commit_plan_change, and then the flag
--  that lets the new code sell trip passes.
--
--  Giving or taking back the days of a pass changes two rows: the purchase, which records
--  that it was done, and the profile, which holds the days. As two separate requests they
--  could half happen, or happen twice when PayPal delivered the same event twice at once.
--  A function runs in one transaction, so both rows change or neither does.
--
--  The caller sends the purchase and the plan as it read them. If either has changed since,
--  nothing is written and the answer is 'changed': the caller reads again and decides again.
--  The dates are worked out in src/lib/server/planLedger.ts. This only writes them.
--
--  It touches no existing row when it is run, and the code that is live now ignores it.
--  Without it the new code refuses to sell passes, and a pass that was already paid waits.

create or replace function public.commit_plan_change(
  p_purchase   uuid,
  p_seen       timestamptz,  -- purchases.updated_at as it was read
  p_note       text,
  p_status     text,
  p_was_plan   text,         -- the plan as it was read. No profile row reads as free
  p_was_until  timestamptz,
  p_was_source text,
  p_write      boolean,      -- false: record the purchase only
  p_plan       text,
  p_until      timestamptz,
  p_source     text
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  buyer uuid;
  cur   record;
begin
  -- Always the purchase first and the profile second, so two calls cannot block each other for good.
  select user_id into buyer
  from public.purchases
  where id = p_purchase and updated_at = p_seen
  for update;
  if not found then
    return 'changed';
  end if;

  if p_write then
    -- Somebody can pay before they ever saved a profile
    insert into public.profiles (user_id) values (buyer) on conflict (user_id) do nothing;
  end if;

  select plan, plan_until, plan_source into cur
  from public.profiles
  where user_id = buyer
  for update;
  if coalesce(cur.plan, 'free') is distinct from p_was_plan
     or cur.plan_until is distinct from p_was_until
     or cur.plan_source is distinct from p_was_source then
    return 'changed';
  end if;

  if p_write then
    update public.profiles
    set plan = p_plan, plan_until = p_until, plan_source = p_source, updated_at = now()
    where user_id = buyer;
  end if;

  update public.purchases
  set note = p_note,
      status = p_status,
      -- Always later than what was read, so a second call with the same p_seen finds nothing
      updated_at = greatest(clock_timestamp(), p_seen + interval '1 millisecond')
  where id = p_purchase;

  return 'done';
end
$$;

-- Only the server. A signed-in user who could call this could give themselves a plan.
revoke execute on function public.commit_plan_change(uuid, timestamptz, text, text, text, timestamptz, text, boolean, text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.commit_plan_change(uuid, timestamptz, text, text, text, timestamptz, text, boolean, text, timestamptz, text)
  to service_role;

-- PostgREST learns about new functions only when it reloads
notify pgrst, 'reload schema';

-- The readiness flag, last on purpose: if anything above failed, passes stay unsellable.
insert into public.app_flags (key, value)
values ('plan_change_ready', 'true'::jsonb)
on conflict (key) do update set value = 'true'::jsonb, updated_at = now();

-- ---------- Verification ----------
--  Should return one row, true:
--
--    select value from public.app_flags where key = 'plan_change_ready';
--
--  `sql/supabase-check.sql` reports whether this file has been run.
