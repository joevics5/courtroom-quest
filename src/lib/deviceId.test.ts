// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { getDeviceId, isDeviceId, resetDeviceIdCache } from './deviceId';

const clearCookie = () => { document.cookie = 'cq_device=; max-age=0; path=/'; };

describe('device id', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearCookie();
    resetDeviceIdCache();
  });

  it('makes a UUID once and keeps returning the same one', async () => {
    const a = await getDeviceId();
    resetDeviceIdCache();
    const b = await getDeviceId();
    expect(isDeviceId(a)).toBe(true);
    expect(b).toBe(a);
  });

  it('writes it to localStorage and a cookie', async () => {
    const id = await getDeviceId();
    expect(window.localStorage.getItem('cq_device')).toBe(id);
    expect(document.cookie).toContain(`cq_device=${id}`);
  });

  it('survives clearing localStorage: it comes back from the cookie', async () => {
    const id = await getDeviceId();
    window.localStorage.clear();
    resetDeviceIdCache();
    expect(await getDeviceId()).toBe(id);
    expect(window.localStorage.getItem('cq_device')).toBe(id); // and is written back
  });

  it('survives clearing the cookie: it comes back from localStorage', async () => {
    const id = await getDeviceId();
    clearCookie();
    resetDeviceIdCache();
    expect(await getDeviceId()).toBe(id);
    expect(document.cookie).toContain(`cq_device=${id}`);
  });

  it('ignores a stored value that is not a UUID', async () => {
    window.localStorage.setItem('cq_device', 'hello');
    const id = await getDeviceId();
    expect(isDeviceId(id)).toBe(true);
    expect(id).not.toBe('hello');
  });
});
