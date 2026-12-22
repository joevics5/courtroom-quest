// Starts a Pro subscription: asks Paystack for a checkout page for the signed-in player and returns its address.
// The player has to have a real account (an email), because Paystack needs one and the receipt goes there.
//
// Secrets to set:  PAYSTACK_SECRET_KEY, PAYSTACK_BASIC_PLAN_CODE ($5.99 plan), PAYSTACK_PRO_PLAN_CODE ($10.99 plan), and optionally SITE_URL (where Paystack sends the
// player back to, e.g. https://www.courtroomgambit.app) and ALLOWED_ORIGINS.

import { createClient } from "npm:@supabase/supabase-js@2";

// Sites allowed to call this function from a browser. The ALLOWED_ORIGINS secret (comma separated) replaces this list,
// e.g. to add a preview address. Browsers on other sites are refused; the sign-in + quota checks are the real protection.
const DEFAULT_ORIGINS = [
  "https://www.courtroomgambit.app",
  "https://courtroomgambit.app",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
];
const ALLOWED = (() => {
  const set = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  return set.length ? set : DEFAULT_ORIGINS;
})();

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allow = ALLOWED.includes(origin) ? origin : ALLOWED[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
    "Vary": "Origin",
  };
}

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const auth = req.headers.get("Authorization");
    if (!auth) return reply({ error: "Not signed in" }, 401);
    const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: u, error: uErr } = await client.auth.getUser();
    if (uErr || !u?.user) return reply({ error: "Not signed in" }, 401);
    const user = u.user;
    if (user.is_anonymous || !user.email) return reply({ error: "account_required" }, 403);

    // Which plan the player chose. Anything else is refused (an old app that sends nothing must not buy by accident).
    let requested = "";
    try { requested = String((await req.json())?.plan ?? ""); } catch { /* no body */ }
    if (requested !== "basic" && requested !== "pro") return reply({ error: "unknown_plan" }, 400);

    const secretKey = Deno.env.get("PAYSTACK_SECRET_KEY");
    const planCode = Deno.env.get(requested === "basic" ? "PAYSTACK_BASIC_PLAN_CODE" : "PAYSTACK_PRO_PLAN_CODE");
    if (!secretKey || !planCode) {
      console.error(`[paystack-checkout] not configured: PAYSTACK_SECRET_KEY / PAYSTACK_${requested.toUpperCase()}_PLAN_CODE`);
      return reply({ error: "Payments are not set up yet." }, 503);
    }

    // Already on a paid plan: do not take a second payment. (Changing plan: manage or cancel the current one first.)
    const { data: sub } = await client
      .from("subscriptions")
      .select("status, current_period_end")
      .eq("user_id", user.id)
      .maybeSingle();
    if (sub && ["active", "trialing", "past_due"].includes(sub.status) && (!sub.current_period_end || new Date(sub.current_period_end) > new Date())) {
      return reply({ error: "already_pro" }, 409);
    }

    const paystack = (path: string, init?: RequestInit) =>
      fetch(`https://api.paystack.co${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15_000),
      });

    // The plan decides the price and currency; Paystack still wants an amount on the transaction.
    const planRes = await paystack(`/plan/${encodeURIComponent(planCode)}`);
    const plan = await planRes.json();
    if (!planRes.ok || !plan?.data?.amount) {
      console.error(`[paystack-checkout] could not read the plan (HTTP ${planRes.status})`);
      return reply({ error: "Could not start the payment. Please try again." }, 502);
    }

    const siteUrl = Deno.env.get("SITE_URL") ?? req.headers.get("Origin") ?? "";
    const initRes = await paystack("/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        email: user.email,
        amount: plan.data.amount,
        currency: plan.data.currency,
        plan: planCode,
        metadata: { user_id: user.id, purpose: "subscription", plan: requested },
        ...(siteUrl ? { callback_url: `${siteUrl.replace(/\/$/, "")}/?upgrade=success` } : {}),
      }),
    });
    const init = await initRes.json();
    if (!initRes.ok || !init?.data?.authorization_url) {
      console.error(`[paystack-checkout] initialize failed (HTTP ${initRes.status}): ${init?.message ?? "unknown"}`);
      return reply({ error: "Could not start the payment. Please try again." }, 502);
    }
    return reply({ url: init.data.authorization_url, reference: init.data.reference });
  } catch (err) {
    console.error("[paystack-checkout]", err instanceof Error ? err.message : "unknown");
    return reply({ error: "Could not start the payment. Please try again." }, 500);
  }
});
