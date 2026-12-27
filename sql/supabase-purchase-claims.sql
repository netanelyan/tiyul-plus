-- ============================================================
--  tiyul+ - one payment at a time (purchases)
--  Run once, before or after the deploy. Safe to run twice.
-- ============================================================
--
--  What this file does: adds two partial unique indexes on public.purchases, so the
--  database itself refuses a second payment claim while another one is active.
--
--  A claim is a pending purchase whose `note` is 'capturing' or starts with 'claim:'.
--  The server writes it just before it asks PayPal to take the money
--  (src/lib/server/capturePurchase.ts) and removes it when the payment is settled.
--
--  The code works without these indexes. They are a second lock, for the case where two
--  requests interleave in a way the code did not foresee.
--
--  Why NOT on paid purchases: a second pass is a legitimate renewal, a revoked check may
--  be bought again, and a unique key on 'paid' would make the database reject the record
--  of money PayPal has already taken.
--
--  Two indexes because the products differ: a check is bought per trip, a pass per
--  account. `mode` is part of both, so a sandbox test never blocks a real payment.
--
--  If this fails with "could not create unique index", two claims are active right now.
--  Nothing was changed. Wait a few minutes and run it again.

create unique index if not exists purchases_active_check_claim_uidx
  on public.purchases (user_id, product, trip_id, mode)
  where status = 'pending'
    and product <> 'trip-pass'
    and (note = 'capturing' or note like 'claim:%');

create unique index if not exists purchases_active_pass_claim_uidx
  on public.purchases (user_id, product, mode)
  where status = 'pending'
    and product = 'trip-pass'
    and (note = 'capturing' or note like 'claim:%');

-- ---------- Verification ----------
--  Should return two rows:
--
--    select indexname from pg_indexes
--    where tablename = 'purchases' and indexname like 'purchases_active_%';
--
--  `sql/supabase-check.sql` reports whether this file has been run.
