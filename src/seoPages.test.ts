import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

// Only the home page and these static marketing pages may be indexed. Everything else must stay noindex.
const PUBLIC_PAGES = ['play-lawyer-game', 'courtroom-simulator', 'multiplayer-attorney-game'];
const read = (p: string) => readFileSync(p, 'utf8');

describe('search indexing rules', () => {
  it('keeps the app shell noindex', () => {
    expect(read('index.html')).toMatch(/<meta name="robots" content="noindex, nofollow"/);
  });

  it('keeps the global noindex header and detaches it only for the public pages', () => {
    const headers = read('public/_headers');
    expect(headers).toMatch(/\/\*\n(?:  .+\n)*  X-Robots-Tag: noindex, nofollow/);
    const detached = [...headers.matchAll(/^(\/[^\n]*)\n  ! X-Robots-Tag/gm)].map((m) => m[1]);
    expect(detached.sort()).toEqual(['/', ...PUBLIC_PAGES.map((p) => `/${p}`)].sort());
  });

  it('lists only the home page and the public pages in the sitemap', () => {
    const locs = [...read('public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs.sort()).toEqual(['https://www.courtroomgambit.app/', ...PUBLIC_PAGES.map((p) => `https://www.courtroomgambit.app/${p}`)].sort());
  });

  it.each(PUBLIC_PAGES)('%s is a complete, indexable static page', (slug) => {
    const file = `public/${slug}.html`;
    expect(existsSync(file)).toBe(true);
    const html = read(file);
    expect(html).not.toMatch(/noindex/i);
    expect(html).toContain(`<link rel="canonical" href="https://www.courtroomgambit.app/${slug}">`);
    expect(html.match(/<h1>/g)).toHaveLength(1);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? '';
    expect(title.length).toBeGreaterThan(20);
    expect(title.length).toBeLessThanOrEqual(65);
    expect(html).toMatch(/<meta name="description" content="[^"]{100,170}"/);
    expect(html).not.toMatch(/<script(?![^>]*application\/ld\+json)/); // no app code, no Supabase, no guest sign-ins
    expect(html).toMatch(/href="\/\?utm_source=seo/);
  });
});
