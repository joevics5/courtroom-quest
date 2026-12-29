// Which pages search engines may index. Kept apart from index.ts because a Worker file may only export
// its handler: any other export stops the Worker from starting.
//
// The game is not meant to be found in search. Only these public marketing pages are. Everything else
// (the app, the dashboard, guest and signed-in screens, /share, /watch, /case) gets a noindex header.

export const INDEXABLE_PATHS = ['/play-lawyer-game', '/courtroom-simulator', '/multiplayer-attorney-game'];

/** The X-Robots-Tag value a page should carry, or null to leave it indexable. */
export function robotsHeaderFor(url: URL): string | null {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  return INDEXABLE_PATHS.includes(path) ? null : 'noindex, nofollow';
}
