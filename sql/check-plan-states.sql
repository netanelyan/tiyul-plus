-- tiyul+ - is any account's plan in the wrong state?
--
-- Read only: it changes nothing and shows only counts, no names, emails or ids.
-- It works before and after supabase-plan-change.sql. The last line is information.
-- Every other number should be 0 before the release. Afterwards line 6 can also count people whose
-- subscription ended as it should and whose waiting days are running now.
-- supabase-trip-pass.sql and supabase-paypal-subs.sql must have been run.

with p as (
  select *, (plan <> 'free' and (plan_until is null or plan_until > now())) as active
  from public.profiles
)
select 1 as line, 'A PayPal subscriber marked stripe by a promo code: cancelling before this release did not end it' as problem, count(*) as accounts
from p where active and plan_until is null and plan_source = 'stripe' and paypal_subscription_id is not null
union all
select 2, 'Marked stripe with no subscription: a grant without an end that a promo code renamed', count(*)
from p where active and plan_until is null and plan_source = 'stripe' and paypal_subscription_id is null
union all
select 3, 'A code or a pass without an end date', count(*)
from p where active and plan_until is null and plan_source in ('promo', 'trip_pass')
union all
select 4, 'A paid plan with no end and no source', count(*)
from p where active and plan_until is null and plan_source is null
union all
select 5, 'A PayPal plan without a subscription id', count(*)
from p where active and plan_source = 'paypal' and paypal_subscription_id is null
union all
select 6, 'A subscription replaced by a code, a grant or a pass: check in PayPal if it still bills', count(*)
from p where active and paypal_subscription_id is not null and plan_source in ('promo', 'grant', 'trip_pass')
union all
select 7, 'A code was redeemed and its days are missing', count(distinct r.user_id)
from public.promo_redemptions r left join p on p.user_id = r.user_id
where r.redeemed_at + r.days * interval '1 day' > now() and not coalesce(p.active, false)
union all
select 8, 'A paid pass less than 60 days old and no active plan', count(distinct b.user_id)
from public.purchases b left join p on p.user_id = b.user_id
where b.product = 'trip-pass' and b.status = 'paid' and b.paid_at + interval '60 days' > now() and not coalesce(p.active, false)
union all
select 9, 'For information: accounts the owner gave a plan without an end', count(*)
from p where active and plan_until is null and plan_source = 'grant'
order by line;
