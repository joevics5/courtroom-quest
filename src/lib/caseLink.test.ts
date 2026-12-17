import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import { buildCaseLink, clearPendingCase, fetchPublicCase, isCaseId, readPendingCase, rememberPendingCase } from './caseLink';

const ID = 'e0000000-0000-4000-8000-000000000009';

describe('case links', () => {
  beforeEach(() => { window.localStorage.clear(); rpc.mockReset(); });

  it('builds the canonical link for a case', () => {
    expect(buildCaseLink(ID)).toBe(`https://www.courtroomgambit.app/case/${ID}`);
    expect(buildCaseLink(ID, 'http://localhost:5173/')).toBe(`http://localhost:5173/case/${ID}`);
  });

  it('only accepts real case ids', () => {
    expect(isCaseId(ID)).toBe(true);
    expect(isCaseId('not-an-id')).toBe(false);
    expect(isCaseId(`${ID}/../x`)).toBe(false);
    expect(isCaseId(undefined)).toBe(false);
  });

  it('remembers a case across the sign-in, and forgets it once cleared', () => {
    rememberPendingCase(ID);
    expect(readPendingCase()).toBe(ID);
    clearPendingCase();
    expect(readPendingCase()).toBeNull();
  });

  it('forgets a case left over for more than 3 days', () => {
    const now = Date.now();
    rememberPendingCase(ID, now - 4 * 24 * 60 * 60 * 1000);
    expect(readPendingCase(now)).toBeNull();
    expect(window.localStorage.getItem('cq_pending_case')).toBeNull();
  });

  it('ignores a damaged remembered value', () => {
    window.localStorage.setItem('cq_pending_case', '{"id":"nope","at":1}');
    expect(readPendingCase()).toBeNull();
    window.localStorage.setItem('cq_pending_case', 'not json');
    expect(readPendingCase()).toBeNull();
  });
});

describe('fetching the public case', () => {
  beforeEach(() => rpc.mockReset());

  it('returns the case, witnesses and evidence the server sends', async () => {
    rpc.mockResolvedValue({ data: { case: { id: ID, title: 'T' }, witnesses: [{ id: 'w' }], evidence: [] }, error: null });
    const result = await fetchPublicCase(ID);
    expect(rpc).toHaveBeenCalledWith('get_public_case', { p_case_id: ID });
    expect(result?.case.title).toBe('T');
    expect(result?.witnesses).toHaveLength(1);
  });

  it('returns null when the case is not public, and does not even ask for a bad id', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await fetchPublicCase(ID)).toBeNull();
    rpc.mockClear();
    expect(await fetchPublicCase('bad')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('throws when the server call fails, so the page can offer a retry', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    await expect(fetchPublicCase(ID)).rejects.toBeTruthy();
  });
});
