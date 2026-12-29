import { describe, expect, it } from 'vitest';
import worker from '../worker/index';
import { INDEXABLE_PATHS, robotsHeaderFor } from '../worker/robots';

const header = (u: string) => robotsHeaderFor(new URL(u));
const html = (headers: Record<string, string> = {}) =>
  new Response('<html></html>', { headers: { 'content-type': 'text/html', ...headers } });
const serve = (url: string, asset: Response) =>
  worker.fetch(new Request(url), { ASSETS: { fetch: async () => asset } });

describe('what search engines may index', () => {
  it('lets only the public marketing pages be indexed', () => {
    for (const path of INDEXABLE_PATHS) {
      expect(header(`https://www.courtroomgambit.app${path}`)).toBeNull();
      expect(header(`https://www.courtroomgambit.app${path}/`)).toBeNull();
    }
  });

  it('keeps the game, dashboard, share, watch and case links out of search', () => {
    for (const path of ['/', '/share/abc', '/watch', '/case/123', '/dashboard', '/play', '/anything-else', '/privacy.html']) {
      expect(header(`https://www.courtroomgambit.app${path}`)).toBe('noindex, nofollow');
    }
  });

  it('is not fooled by look-alike paths', () => {
    expect(header('https://www.courtroomgambit.app/play-lawyer-game/extra')).toBe('noindex, nofollow');
    expect(header('https://www.courtroomgambit.app/x/play-lawyer-game')).toBe('noindex, nofollow');
  });

  it('adds noindex to app pages the Worker serves and removes it from marketing pages', async () => {
    const app = await serve('https://www.courtroomgambit.app/', html());
    expect(app.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    const page = await serve('https://www.courtroomgambit.app/courtroom-simulator', html({ 'X-Robots-Tag': 'noindex, nofollow' }));
    expect(page.headers.get('X-Robots-Tag')).toBeNull();
  });

  it('leaves scripts, images and redirects alone', async () => {
    const js = await serve('https://www.courtroomgambit.app/assets/app.js', new Response('x', { headers: { 'content-type': 'text/javascript' } }));
    expect(js.headers.get('X-Robots-Tag')).toBeNull();
    const redirect = await serve('https://www.courtroomgambit.app/privacy.html', new Response(null, { status: 308, headers: { location: '/privacy' } }));
    expect(redirect.status).toBe(308);
  });
});
