// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { startTrialCharge } from './credits';

describe('starting a trial', () => {
  beforeEach(() => rpc.mockReset());

  it('sends this browser\'s device id so the server can count a guest\'s free game by device', async () => {
    rpc.mockResolvedValue({ data: { ok: true, charged: 0, remaining: 0, tier: 'free' }, error: null });
    await startTrialCharge('s1', 5, 'judge');
    expect(rpc).toHaveBeenCalledWith('start_trial', {
      p_session_id: 's1', p_minutes: 5, p_mode: 'judge', p_device: expect.stringMatching(/^[0-9a-f-]{36}$/)
    });
  });

  it('passes the server\'s guest_limit refusal through', async () => {
    rpc.mockResolvedValue({ data: { ok: false, error: 'guest_limit', tier: 'guest' }, error: null });
    const r = await startTrialCharge('s2', 5, 'judge');
    expect(r).toMatchObject({ ok: false, error: 'guest_limit', tier: 'guest' });
  });
});
