// Which requests move to the www address. Kept apart from index.ts because a Worker file may only export
// its handler: any other export stops the Worker from starting.

export const BARE_HOST = 'courtroomgambit.app';
export const CANONICAL_HOST = 'www.courtroomgambit.app';

/**
 * Where a request should be sent instead, or null to serve it normally.
 * Only the bare host redirects (www never does, so there is no loop). The path and the query string
 * are carried over; the #fragment never reaches the server and the browser keeps it by itself.
 */
export function redirectTarget(url: URL): string | null {
  if (url.hostname.toLowerCase() !== BARE_HOST) return null;
  return `https://${CANONICAL_HOST}${url.pathname}${url.search}`;
}
