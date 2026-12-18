// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { GUEST_GAME_LIMIT, guestGamesOnDevice, guestNeedsAccount, recordGuestGame, syncGuestStatus } from './guestLimit';

const guest = { is_anonymous: true };

describe('guest game limit', () => {
  beforeEach(() => {
    window.localStorage.clear();
    rpc.mockReset();
  });

  it('is exactly one free game', () => {
    expect(GUEST_GAME_LIMIT).toBe(1);
  });

  it('lets a guest start their first game, then asks for an account for another', () => {
    expect(guestNeedsAccount(guest, {})).toBe(false);
    recordGuestGame('game-1');
    expect(guestNeedsAccount(guest, {})).toBe(true);
    expect(guestNeedsAccount(guest, {}, 'game-2')).toBe(true);
  });

  it('never blocks a guest from continuing their own free game', () => {
    recordGuestGame('game-1');
    expect(guestNeedsAccount(guest, {}, 'game-1')).toBe(false);
  });

  it('counts a game once however many times it is recorded', () => {
    recordGuestGame('game-1');
    recordGuestGame('game-1');
    expect(guestGamesOnDevice()).toBe(1);
  });

  it('counts games on the device, so a fresh guest account does not reset it', () => {
    recordGuestGame('game-1');
    // a new guest account on this browser is a different user object, but the same storage
    expect(guestNeedsAccount({ is_anonymous: true }, {})).toBe(true);
  });

  it('still honours the older stored count', () => {
    window.localStorage.setItem('cq:guestGames', '2');
    expect(guestNeedsAccount(guest, {})).toBe(true);
  });

  it('never blocks a real account or an admin', () => {
    recordGuestGame('game-1');
    expect(guestNeedsAccount({ is_anonymous: false }, {})).toBe(false);
    expect(guestNeedsAccount(guest, { is_admin: true })).toBe(false);
    expect(guestNeedsAccount(null, null)).toBe(false);
  });

  it('learns about games the server counted (new guest account, same device)', async () => {
    rpc.mockResolvedValue({ data: { guest: true, used: 1, blocked: true, session_ids: ['old-game'] }, error: null });
    expect(guestNeedsAccount(guest, {})).toBe(false);
    await syncGuestStatus();
    expect(rpc).toHaveBeenCalledWith('my_guest_status', { p_device: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(guestNeedsAccount(guest, {})).toBe(true);
  });

  it('ignores a failed or non-guest answer', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await syncGuestStatus();
    rpc.mockResolvedValue({ data: { guest: false, session_ids: [] }, error: null });
    await syncGuestStatus();
    expect(guestGamesOnDevice()).toBe(0);
  });
});
