import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import { buildCaseLink, clearPendingCase, fetchPublicCase, isCaseId, parseSide, pendingCaseFromState, readPendingCase, rememberPendingCase } from './caseLink';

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
    expect(readPendingCase()).toEqual({ id: ID, side: null });
    clearPendingCase();
    expect(readPendingCase()).toBeNull();
  });

  it('forgets a case left over for more than 3 days', () => {
    const now = Date.now();
    rememberPendingCase(ID, null, now - 4 * 24 * 60 * 60 * 1000);
    expect(readPendingCase(now)).toBeNull();
    expect(window.localStorage.getItem('cq_pending_case')).toBeNull();
  });

  it('writes the side into the link the way the blog buttons do', () => {
    expect(buildCaseLink(ID, undefined, 'prosecution')).toBe(`https://www.courtroomgambit.app/case/${ID}?side=prosecute`);
    expect(buildCaseLink(ID, undefined, 'defense')).toBe(`https://www.courtroomgambit.app/case/${ID}?side=defend`);
    expect(buildCaseLink(ID, undefined, null)).toBe(`https://www.courtroomgambit.app/case/${ID}`);
  });

  it('reads the side from a link forgivingly, and ignores anything else', () => {
    for (const v of ['prosecute', 'Prosecution', ' PROSECUTOR ']) expect(parseSide(v)).toBe('prosecution');
    for (const v of ['defend', 'defense', 'Defence']) expect(parseSide(v)).toBe('defense');
    for (const v of ['', 'judge', 'prosecute;drop', null, undefined, 5]) expect(parseSide(v)).toBeNull();
  });

  it('remembers the side along with the case', () => {
    rememberPendingCase(ID, 'defense');
    expect(readPendingCase()).toEqual({ id: ID, side: 'defense' });
    window.localStorage.setItem('cq_pending_case', JSON.stringify({ id: ID, side: 'hacker', at: Date.now() }));
    expect(readPendingCase()).toEqual({ id: ID, side: null });
  });

  it('reads the backup carried in the page change, and ignores a bad one', () => {
    expect(pendingCaseFromState({ pendingCase: { id: ID, side: 'prosecution' } })).toEqual({ id: ID, side: 'prosecution' });
    expect(pendingCaseFromState({ pendingCase: { id: ID, side: 'x' } })).toEqual({ id: ID, side: null });
    expect(pendingCaseFromState({ pendingCase: { id: 'nope' } })).toBeNull();
    expect(pendingCaseFromState(null)).toBeNull();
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
