import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import { customCaseAdvice, customCaseSaveError, parseCustomCaseStatus } from './customCaseLimit';

describe('custom case limit', () => {
  it('reads the status the server sends', () => {
    expect(parseCustomCaseStatus({ enforced: true, allowed: false, pro: true, limit: 5, used: 5, left: 0 }))
      .toEqual({ enforced: true, allowed: false, pro: true, limit: 5, used: 5, left: 0 });
    expect(parseCustomCaseStatus({ enforced: true, allowed: false, pro: false, limit: 5, used: 0, left: 5 }))
      .toMatchObject({ pro: false, allowed: false });
  });

  it('treats missing or odd data as no limit info', () => {
    expect(parseCustomCaseStatus(null)).toBeNull();
    expect(parseCustomCaseStatus({})).toMatchObject({ enforced: false, allowed: true });
  });

  it('recognises the database refusals when saving', () => {
    expect(customCaseSaveError('Saving case failed: custom_case_pro_only')).toBe('pro_required');
    expect(customCaseSaveError('Saving case failed: custom_case_limit')).toBe('limit_reached');
    expect(customCaseSaveError('network down')).toBeNull();
  });
});

describe('pressing "create custom case"', () => {
  beforeEach(() => rpc.mockReset());
  const status = (over = {}) => ({ data: { enforced: true, allowed: true, pro: true, limit: 5, used: 1, left: 4, ...over }, error: null });

  it('sends a guest to make an account, without asking the server', async () => {
    const advice = await customCaseAdvice(true);
    expect(advice).toMatchObject({ needsAccount: true, canUpgrade: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('offers Pro to a free player', async () => {
    rpc.mockResolvedValue(status({ pro: false, allowed: false, left: 5, used: 0 }));
    expect(await customCaseAdvice(false)).toMatchObject({ needsAccount: false, canUpgrade: true });
  });

  it('says the month is used up for a Pro player at the limit, with no upgrade', async () => {
    rpc.mockResolvedValue(status({ allowed: false, used: 5, left: 0 }));
    expect(await customCaseAdvice(false)).toMatchObject({ needsAccount: false, canUpgrade: false });
  });

  it('lets a Pro player, an admin, or anyone while credits are off go ahead', async () => {
    rpc.mockResolvedValue(status());
    expect(await customCaseAdvice(false)).toBeNull();
    rpc.mockResolvedValue(status({ enforced: false }));
    expect(await customCaseAdvice(false)).toBeNull();
  });

  it('lets them in when the status cannot be read (the database still refuses a bad save)', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect(await customCaseAdvice(false)).toBeNull();
  });
});
