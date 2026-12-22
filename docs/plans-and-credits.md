# Plans and credits

One credit is 5 minutes of courtroom time: 5 min = 1 credit, 10 = 2, 20 = 4, 30 = 6.

| Who | Credits | Notes |
|---|---|---|
| Guest | 1, once | Can only start the 5-minute trial. One game per device. After it, the verdict screen asks them to create a free account. |
| Free account | 10 a month (calendar month, UTC) | Speak Your Case (voice input). 5 and 10-minute trials, bench only, no hard or famous cases. |
| Pro, $5.99 | 60 a month (the free 10 + 50) | Everything in Free plus 20 and 30-minute trials, jury trials, hard and famous cases, custom cases. |
| Elite, $10.99 | 60 a month | Everything in Pro plus Live Voice (witnesses answer out loud, in real time). Shown as "coming soon" until the `live_voice` flag is switched on. |

Both paid plans count as "paid" for every lock. Which plan a player is on is `subscriptions.plan` (`pro` | `elite`). The internal `tier` value `pro` means "paid" (either plan), not the Pro plan.

## Numbers live in
- Database: `credit_cost()`, `credits_guest()`, `credits_free_monthly()`, `credits_plan_bonus()` (migration `20261220000000_plans_and_proportional_credits.sql`).
- App: `src/lib/plans.ts` (prices and credit counts shown to players, keep in step with the database).

## Switches
- `app_flags.credits_enforced`: credits only apply when on (currently off).
- `app_flags.live_voice`: turns Elite on for sale and Live Voice on for Elite players (currently off).

## Paystack
Create two monthly plans and set the secrets on the Supabase project:
- `PAYSTACK_PRO_PLAN_CODE` = the $5.99 plan (unchanged if it already holds the $5.99 plan's code)
- `PAYSTACK_ELITE_PLAN_CODE` = the new $10.99 plan

The checkout and webhook functions read both. A player on one plan who wants the other should cancel first
(Manage subscription); the checkout refuses to start a second subscription.
