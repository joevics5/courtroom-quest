import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const from = vi.fn();
vi.mock('./supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));

import { db } from './database';

const base = { session_id: 's1', outcome: 'win' as const, reasoning: 'Guilty.', evidence_cited: ['A'], score: 80 };

describe('saving a verdict', () => {
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
  });

  it('goes through the server function, never a direct insert into verdicts', async () => {
    rpc.mockResolvedValue({ data: { id: 'v1', ...base }, error: null });
    const saved = await db.verdicts.createVerdict(base);
    expect(from).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('submit_verdict', {
      p_session_id: 's1',
      p_outcome: 'win',
      p_reasoning: 'Guilty.',
      p_evidence_cited: ['A'],
      p_score: 80,
      p_witness_performance: null,
      p_missed_opportunities: null,
      p_forfeit: false
    });
    expect(saved.id).toBe('v1');
  });

  it('marks a forfeit so the server can refuse to count it as a win for the player who gave up', async () => {
    rpc.mockResolvedValue({ data: { id: 'v2' }, error: null });
    await db.verdicts.createVerdict({ ...base, outcome: 'lose', evidence_cited: [], score: 0 }, { forfeit: true });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_forfeit: true, p_outcome: 'lose' });
  });

  it('throws when the server refuses, so the game falls back to its neutral verdict', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'trial_too_short' } });
    await expect(db.verdicts.createVerdict(base)).rejects.toMatchObject({ message: 'trial_too_short' });
  });
});
