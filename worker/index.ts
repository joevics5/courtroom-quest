// Courtroom Gambit's front door on Cloudflare.
//
// The site is static files, but one thing needs code: the bare address courtroomgambit.app must send
// visitors to www.courtroomgambit.app (one canonical address for search engines, share links, sign-in and
// payment returns). A `_redirects` file can't do this because it can't look at the host name.
//
// Everything else is passed straight to the static files, so the game behaves exactly as before.
// Both host names are listed under `routes` in wrangler.jsonc.

import { redirectTarget } from './redirect';

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const target = redirectTarget(new URL(request.url));
    // 308 = permanent, and the request method is kept (a POST stays a POST).
    if (target) return Response.redirect(target, 308);
    return env.ASSETS.fetch(request);
  }
};
