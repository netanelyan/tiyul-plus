-- ============================================================
--  tiyul+ - a pass changes the plan exactly once
--  Run BEFORE the deploy. Safe to run twice.
-- ============================================================
--
--  What this file does: adds one column (profiles.pass_hold), two functions
--  (public.commit_plan_change and public.redeem_promo_plan), and then the flag that lets the new code sell trip passes.
--
--  Starting or ending a subscription goes through it too, because the days left on a pass
--  wait while Pro runs and continue after it.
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
--  It changes no existing data when it is run, and the code that is live now ignores it.
--  Without it the new code refuses to sell passes, and paid passes and subscriptions wait.

-- The days of a pass that wait while a Pro subscription runs:
--   {"ms": time left, "plan", "source", "unlimited", "pauses": [{"from": Pro began, "to": Pro ended}]}
-- The days of a promo code or of an owner's grant wait the same way. `unlimited` is a grant
-- without an end that comes back afterwards.
-- `pauses` stays afterwards: a later refund needs it to know where each pass's days lie.
-- Signed-in users cannot write it, because their UPDATE right is given per column.
alter table public.profiles add column if not exists pass_hold jsonb;

create or replace function public.commit_plan_change(
  p_purchase uuid,         -- null: a subscription started or ended, no purchase changes
  p_seen     timestamptz,  -- purchases.updated_at as it was read
  p_note     text,
  p_status   text,
  p_user     uuid,         -- used only without a purchase
  p_was      jsonb,        -- plan, plan_until, plan_source, pass_hold, paypal_subscription_id as they were read
  p_next     jsonb         -- the same five, or null to leave the profile alone
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  buyer uuid := p_user;
  cur   record;
begin
  -- Always the purchase first and the profile second, so two calls cannot block each other for good.
  if p_purchase is not null then
    select user_id into buyer
    from public.purchases
    where id = p_purchase and updated_at = p_seen
    for update;
    if not found then
      return 'changed';
    end if;
  end if;

  if p_next is not null then
    -- Somebody can pay before they ever saved a profile
    insert into public.profiles (user_id) values (buyer) on conflict (user_id) do nothing;
  end if;

  select plan, plan_until, plan_source, pass_hold, paypal_subscription_id into cur
  from public.profiles
  where user_id = buyer
  for update;
  -- No profile row reads as free
  if coalesce(cur.plan, 'free') is distinct from p_was->>'plan'
     or cur.plan_until is distinct from (p_was->>'plan_until')::timestamptz
     or cur.plan_source is distinct from p_was->>'plan_source'
     or cur.pass_hold is distinct from nullif(p_was->'pass_hold', 'null'::jsonb)
     or cur.paypal_subscription_id is distinct from p_was->>'paypal_subscription_id' then
    return 'changed';
  end if;

  if p_next is not null then
    update public.profiles
    set plan = p_next->>'plan',
        plan_until = (p_next->>'plan_until')::timestamptz,
        plan_source = p_next->>'plan_source',
        pass_hold = nullif(p_next->'pass_hold', 'null'::jsonb),
        paypal_subscription_id = p_next->>'paypal_subscription_id',
        updated_at = now()
    where user_id = buyer;
  end if;

  if p_purchase is not null then
    update public.purchases
    set note = p_note,
        status = p_status,
        -- Always later than what was read, so a second call with the same p_seen finds nothing
        updated_at = greatest(clock_timestamp(), p_seen + interval '1 millisecond')
    where id = p_purchase;
  end if;

  return 'done';
end
$$;

-- Only the server. A signed-in user who could call this could give themselves a plan.
revoke execute on function public.commit_plan_change(uuid, timestamptz, text, text, uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.commit_plan_change(uuid, timestamptz, text, text, uuid, jsonb, jsonb)
  to service_role;

-- Uses up a promo code and gives its days, or does neither. `redeem_promo` counts and locks as
-- before. If the plan changed meanwhile, the exception undoes the redemption too.
create or replace function public.redeem_promo_plan(
  p_code text,
  p_user uuid,
  p_days integer,  -- the days the caller worked with
  p_was  jsonb,
  p_next jsonb
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  got integer;
begin
  got := public.redeem_promo(p_code, p_user);
  if got = -1 then
    return 'already_redeemed';
  end if;
  if got is null or got <= 0 then
    return 'invalid_code';
  end if;
  if got <> p_days or public.commit_plan_change(null, null, null, null, p_user, p_was, p_next) <> 'done' then
    raise exception using errcode = 'PLNCH';
  end if;
  return 'done';
exception
  when sqlstate 'PLNCH' then
    return 'changed';
end
$$;

revoke execute on function public.redeem_promo_plan(text, uuid, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.redeem_promo_plan(text, uuid, integer, jsonb, jsonb) to service_role;
-- It runs with the rights of its caller, so the caller needs this one as well
do $$
begin
  if to_regprocedure('public.redeem_promo(text, uuid)') is not null then
    grant execute on function public.redeem_promo(text, uuid) to service_role;
  end if;
end
$$;

-- PostgREST learns about new functions only when it reloads
notify pgrst, 'reload schema';

-- The readiness flag, last on purpose. It looks at what is really in the database, because
-- psql goes on after an error, and a flag without the function would sell passes that wait.
-- "v2" because an earlier draft of this file set plan_change_ready for a smaller function.
do $$
declare
  fn regprocedure := to_regprocedure('public.commit_plan_change(uuid, timestamptz, text, text, uuid, jsonb, jsonb)');
  ready boolean := false;
begin
  if fn is not null then
    ready := has_function_privilege('service_role', fn, 'execute')
      and not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'profiles' and column_name = 'pass_hold'
      );
  end if;
  insert into public.app_flags (key, value)
  values ('plan_change_v2_ready', to_jsonb(ready))
  on conflict (key) do update set value = excluded.value, updated_at = now();
  if ready then
    raise notice 'plan_change_v2_ready is set. Passes can be sold.';
  else
    raise warning 'Something above failed, so passes stay unsellable. Fix the error and run this file again.';
  end if;
end
$$;

-- ---------- Verification ----------
--  Should return one row, true:
--
--    select value from public.app_flags where key = 'plan_change_v2_ready';
--
--  `sql/supabase-check.sql` reports whether this file has been run.
