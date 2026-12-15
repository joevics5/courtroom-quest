import { describe, expect, it, vi } from 'vitest';
import worker from '../worker/index';
import { redirectTarget } from '../worker/redirect';

const target = (u: string) => redirectTarget(new URL(u));

describe('bare address redirect', () => {
  it('sends the bare domain to www, keeping the path and the query', () => {
    expect(target('https://courtroomgambit.app/')).toBe('https://www.courtroomgambit.app/');
    expect(target('https://courtroomgambit.app/share/abc')).toBe('https://www.courtroomgambit.app/share/abc');
    expect(target('https://courtroomgambit.app/?challenge=123&x=y')).toBe('https://www.courtroomgambit.app/?challenge=123&x=y');
    expect(target('http://courtroomgambit.app/privacy.html')).toBe('https://www.courtroomgambit.app/privacy.html');
  });

  it('never redirects www (no loop) or any other host', () => {
    expect(target('https://www.courtroomgambit.app/')).toBeNull();
    expect(target('https://courtroom-gambit.example.workers.dev/')).toBeNull();
    expect(target('https://evil-courtroomgambit.app/')).toBeNull();
  });

  it('ignores upper case in the host name', () => {
    expect(target('https://CourtroomGambit.APP/x')).toBe('https://www.courtroomgambit.app/x');
  });
});

describe('worker', () => {
  const env = () => ({ ASSETS: { fetch: vi.fn().mockResolvedValue(new Response('page')) } });

  it('answers the bare domain with a permanent 308 and does not touch the files', async () => {
    const e = env();
    const res = await worker.fetch(new Request('https://courtroomgambit.app/a?b=1', { method: 'POST' }), e);
    expect(res.status).toBe(308);
    expect(res.headers.get('Location')).toBe('https://www.courtroomgambit.app/a?b=1');
    expect(e.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('passes www requests to the static files unchanged', async () => {
    const e = env();
    const req = new Request('https://www.courtroomgambit.app/watch');
    const res = await worker.fetch(req, e);
    expect(await res.text()).toBe('page');
    expect(e.ASSETS.fetch).toHaveBeenCalledWith(req);
  });
});
