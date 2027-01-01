import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import worker from '../worker/index';
import { homeShell } from '../worker/home';
import { INDEXABLE_PATHS, robotsHeaderFor } from '../worker/robots';

const SITE = 'https://www.courtroomgambit.app';
const header = (u: string) => robotsHeaderFor(new URL(u));
const html = (body = '<html></html>', headers: Record<string, string> = {}) =>
  new Response(body, { headers: { 'content-type': 'text/html', ...headers } });
const serve = (url: string, asset: Response) => worker.fetch(new Request(url), { ASSETS: { fetch: async () => asset } });
const shell = readFileSync('index.html', 'utf8');

describe('what search engines may index', () => {
  it('lets only the home page and the public marketing pages be indexed', () => {
    expect(INDEXABLE_PATHS).toEqual(['/', '/play-lawyer-game', '/courtroom-simulator', '/multiplayer-attorney-game']);
    for (const path of INDEXABLE_PATHS) expect(header(`${SITE}${path}`)).toBeNull();
    for (const path of INDEXABLE_PATHS.slice(1)) expect(header(`${SITE}${path}/`)).toBeNull();
  });

  it('keeps the game, dashboard, share, watch and case links out of search', () => {
    for (const path of ['/share/abc', '/watch', '/case/123', '/dashboard', '/play', '/anything-else', '/privacy.html']) {
      expect(header(`${SITE}${path}`)).toBe('noindex, nofollow');
    }
  });

  it('keeps private invitation links and variants of the home page out of search', () => {
    for (const query of ['?challenge=123', '?case=1', '?side=defend', '?challenge=1&utm_source=x']) {
      expect(header(`${SITE}/${query}`)).toBe('noindex, nofollow');
    }
  });

  it('does not mind campaign tags', () => {
    expect(header(`${SITE}/?utm_source=seo&utm_medium=landing`)).toBeNull();
    expect(header(`${SITE}/courtroom-simulator?utm_campaign=x`)).toBeNull();
  });

  it('is not fooled by look-alike paths', () => {
    expect(header(`${SITE}/play-lawyer-game/extra`)).toBe('noindex, nofollow');
    expect(header(`${SITE}/x/play-lawyer-game`)).toBe('noindex, nofollow');
  });
});

describe('the Worker', () => {
  it('adds noindex to app pages and removes it from marketing pages', async () => {
    const app = await serve(`${SITE}/share/abc`, html(shell));
    expect(app.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(await app.text()).toContain('content="noindex, nofollow"');
    const page = await serve(`${SITE}/courtroom-simulator`, html('<html></html>', { 'X-Robots-Tag': 'noindex, nofollow' }));
    expect(page.headers.get('X-Robots-Tag')).toBeNull();
  });

  it('turns the shell into an indexable home page with an introduction', async () => {
    const res = await serve(`${SITE}/`, html(shell, { 'X-Robots-Tag': 'noindex, nofollow', etag: '"abc"' }));
    const body = await res.text();
    expect(res.headers.get('X-Robots-Tag')).toBeNull();
    expect(res.headers.get('etag')).toBeNull();
    expect(body).toContain('content="index, follow');
    expect(body).not.toContain('content="noindex');
    expect(body).toContain(`<link rel="canonical" href="${SITE}/" />`);
    expect(body).toContain('application/ld+json');
    expect(body.match(/<h1>/g)).toHaveLength(1);
    expect(body).toContain('<div id="root"><style>');
    expect(body).toContain('href="/play-lawyer-game"');
  });

  it('leaves private links to the home page noindex and untouched', async () => {
    const res = await serve(`${SITE}/?challenge=42`, html(shell));
    const body = await res.text();
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(body).toContain('content="noindex, nofollow"');
    expect(body).toContain('<div id="root"></div>');
  });

  it('leaves scripts, images and redirects alone', async () => {
    const js = await serve(`${SITE}/assets/app.js`, new Response('x', { headers: { 'content-type': 'text/javascript' } }));
    expect(js.headers.get('X-Robots-Tag')).toBeNull();
    const redirect = await serve(`${SITE}/privacy.html`, new Response(null, { status: 308, headers: { location: '/privacy' } }));
    expect(redirect.status).toBe(308);
  });
});

describe('homeShell', () => {
  it('returns the page untouched if the shell changes shape, so it stays noindex', () => {
    const changed = shell.replace('<div id="root"></div>', '<div id="app"></div>');
    expect(homeShell(changed)).toBe(changed);
    const noRobots = shell.replace(/<meta\s+name="robots"[^>]*>/i, '');
    expect(homeShell(noRobots)).toBe(noRobots);
  });
});
