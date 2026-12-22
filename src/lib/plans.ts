/** What each plan costs and includes. The prices must match the Paystack plans; the credit numbers must match the
 *  database (credits_guest / credits_free_monthly / credits_plan_bonus in the plans_and_proportional_credits migration). */
import type { PlanName } from './credits';

export const GUEST_CREDITS = 1;
export const FREE_CREDITS = 10;
/** Basic and Pro both include the free credits plus 50 more. */
export const PLAN_BONUS_CREDITS = 50;
export const PAID_CREDITS = FREE_CREDITS + PLAN_BONUS_CREDITS;

/** One credit is five minutes of courtroom time. */
export const MINUTES_PER_CREDIT = 5;

export const PLAN_PRICES: Record<PlanName, string> = { basic: '$5.99', pro: '$10.99' };
export const PLAN_ORDER: PlanName[] = ['basic', 'pro'];
