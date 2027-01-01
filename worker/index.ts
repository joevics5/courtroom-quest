// Courtroom Gambit's front door on Cloudflare.
//
// The site is static files, but one thing needs code: the bare address courtroomgambit.app must send
// visitors to www.courtroomgambit.app (one canonical address for search engines, share links, sign-in and
// payment returns). A `_redirects` file can't do this because it can't look at the host name.
//
// Everything else is passed straight to the static files, so the game behaves exactly as before. The one
// addition: pages get an X-Robots-Tag so only the home page and the public marketing pages can be
// indexed (see robots.ts), and the home page's empty shell gets an introduction for search engines (home.ts).
// Both host names are listed under `routes` in wrangler.jsonc.

import { redirectTarget } from './redirect';
import { homeShell } from './home';
import { robotsHeaderFor } from './robots';

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const target = redirectTarget(new URL(request.url));
    // 308 = permanent, and the request method is kept (a POST stays a POST).
    if (target) return Response.redirect(target, 308);
    const response = await env.ASSETS.fetch(request);
    // Only pages (HTML) carry the indexing rule. Scripts, images and redirects pass through untouched.
    if (!(response.headers.get('content-type') ?? '').includes('text/html')) return response;
    const url = new URL(request.url);
    const robots = robotsHeaderFor(url);
    // The home page ("/" with no private query parameters) gets its introduction and indexing tags added.
    const isHome = robots === null && url.pathname === '/' && request.method === 'GET' && response.status === 200;
    let page: Response;
    if (isHome) {
      page = new Response(homeShell(await response.text()), response);
      page.headers.delete('content-length');
      page.headers.delete('etag');
    } else {
      page = new Response(response.body, response);
    }
    if (robots) page.headers.set('X-Robots-Tag', robots);
    else page.headers.delete('X-Robots-Tag');
    return page;
  }
};
