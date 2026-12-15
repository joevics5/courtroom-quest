import { describe, expect, it } from 'vitest';
import { customCaseSaveError, parseCustomCaseStatus } from './customCaseLimit';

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
