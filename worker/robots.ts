// Which pages search engines may index. Kept apart from index.ts because a Worker file may only export
// its handler: any other export stops the Worker from starting.
//
// The game is not meant to be found in search. Only the home page and these public marketing pages are.
// Everything else (the app screens, the dashboard, guest and signed-in views, /share, /watch, /case)
// gets a noindex header.

export const INDEXABLE_PATHS = ['/', '/play-lawyer-game', '/courtroom-simulator', '/multiplayer-attorney-game'];

const NOINDEX = 'noindex, nofollow';

/** True when the only query parameters are campaign tags (utm_*), which do not change the page. */
export function hasOnlyTrackingParams(url: URL): boolean {
  return [...url.searchParams.keys()].every((key) => key.startsWith('utm_'));
}

/** The X-Robots-Tag value a page should carry, or null to leave it indexable. */
export function robotsHeaderFor(url: URL): string | null {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (!INDEXABLE_PATHS.includes(path)) return NOINDEX;
  // Links such as /?challenge=123 are private invitations, not pages to rank.
  return hasOnlyTrackingParams(url) ? null : NOINDEX;
}
