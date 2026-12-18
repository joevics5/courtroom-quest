import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useSyncExternalStore } from 'react';

const CASE_ID = 'e0000000-0000-4000-8000-000000000009';

// A tiny auth store the test can flip from "signed out" to "guest".
const auth = vi.hoisted(() => {
  let user: any = null;
  const listeners = new Set<() => void>();
  return {
    get: () => user,
    set: (u: any) => { user = u; listeners.forEach(l => l()); },
    subscribe: (l: () => void) => { listeners.add(l); return () => listeners.delete(l); },
    signInAsGuest: vi.fn()
  };
});
const mocks = vi.hoisted(() => ({ getCaseWithDetails: vi.fn(), createSession: vi.fn(), updateSession: vi.fn(), getSession: vi.fn() }));

vi.mock('./contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => {
    const user = useSyncExternalStore(auth.subscribe, auth.get);
    return { user, loading: false, signInAsGuest: auth.signInAsGuest, signOut: vi.fn(), signIn: vi.fn(), signUp: vi.fn() };
  }
}));
vi.mock('./contexts/SessionContext', () => ({ SessionProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('./components/LoadingScreen', async () => {
  const { useEffect } = await import('react');
  function FakeLoadingScreen({ onDone }: { onDone: () => void }) { useEffect(() => { onDone(); }, [onDone]); return null; }
  return { default: FakeLoadingScreen };
});
vi.mock('./components/HomePage', () => ({ default: () => <div>HOME PAGE</div> }));
vi.mock('./components/Auth', () => ({ default: () => <div>AUTH PAGE</div> }));
vi.mock('./components/CasePreview', async () => {
  const { useEffect } = await import('react');
  // Behaves like the real screen: a side named in the link is taken once, straight away.
  function FakeCasePreview({ caseTitle, autoSide, onAutoSide, onSelect }: { caseTitle: string; autoSide?: string | null; onAutoSide?: () => void; onSelect: (r: string) => void }) {
    useEffect(() => { if (autoSide) { onAutoSide?.(); onSelect(autoSide); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return <div>ROLE SCREEN for {caseTitle}</div>;
  }
  return { default: FakeCasePreview };
});
vi.mock('./components/Investigation', () => ({ default: () => <div>INVESTIGATION PAGE</div> }));
vi.mock('./components/Tutorial', () => ({ default: () => null }));
vi.mock('./lib/supabase', () => ({
  supabase: {
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }), onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }), single: () => Promise.resolve({ data: null, error: null }) }) }) }),
    channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }),
    removeChannel: vi.fn()
  }
}));
vi.mock('./lib/database', () => {
  const handler: ProxyHandler<object> = {
    get: (_t, prop) => prop === 'getCaseWithDetails' ? mocks.getCaseWithDetails
      : prop === 'createSession' ? mocks.createSession
      : prop === 'updateSession' ? mocks.updateSession
      : prop === 'getSession' ? mocks.getSession
      : (..._args: unknown[]) => Promise.resolve([])
  };
  return { db: new Proxy({}, { get: () => new Proxy({}, handler) }) };
});

import App from './App';
import { rememberPendingCase, readPendingCase } from './lib/caseLink';

const caseDetails = { id: CASE_ID, title: 'The Bake Sale Treasurer', description: 'd', case_summary: 'd', is_preset: true, requested_relief: null };

describe('playing a case from its shared page', () => {
  beforeEach(() => {
    window.localStorage.clear();
    auth.set(null);
    auth.signInAsGuest.mockReset();
    mocks.getCaseWithDetails.mockReset();
    mocks.getCaseWithDetails.mockResolvedValue(caseDetails);
    mocks.createSession.mockReset().mockResolvedValue({ id: 'session-1' });
    mocks.updateSession.mockReset().mockResolvedValue({});
    mocks.getSession.mockReset().mockResolvedValue({ id: 'session-1', current_phase: 'investigation', session_state: {} });
  });

  it('asks a signed-out visitor to play as a guest or sign up, then opens the case', async () => {
    rememberPendingCase(CASE_ID);
    auth.signInAsGuest.mockImplementation(async () => {
      act(() => auth.set({ id: 'guest-1', is_anonymous: true, email: null, user_metadata: {} }));
      return { error: null };
    });
    render(<App />);

    // The choice appears over the home screen, without anything else being pressed.
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(mocks.getCaseWithDetails).not.toHaveBeenCalled();

    // Taking "guest" opens that case.
    const guestButton = Array.from(dialog.querySelectorAll('button')).find(b => /guest/i.test(b.textContent ?? ''));
    expect(guestButton).toBeTruthy();
    guestButton!.click();
    await waitFor(() => expect(mocks.getCaseWithDetails).toHaveBeenCalledWith(CASE_ID));
    expect(await screen.findByText(/ROLE SCREEN for The Bake Sale Treasurer/)).toBeInTheDocument();
    expect(readPendingCase()).toBeNull();
    // No side in the link: the player still chooses one themselves.
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it('forgets the case if the visitor closes the question without choosing', async () => {
    rememberPendingCase(CASE_ID);
    render(<App />);
    await screen.findByRole('dialog');
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(readPendingCase()).toBeNull());
    expect(mocks.getCaseWithDetails).not.toHaveBeenCalled();
  });

  it('opens the case straight away for someone who is already signed in', async () => {
    auth.set({ id: 'user-1', is_anonymous: false, email: 'a@b.co', user_metadata: {} });
    rememberPendingCase(CASE_ID);
    render(<App />);
    await waitFor(() => expect(mocks.getCaseWithDetails).toHaveBeenCalledWith(CASE_ID));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows nothing extra when no case was remembered', async () => {
    render(<App />);
    expect(await screen.findByText('HOME PAGE')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.getCaseWithDetails).not.toHaveBeenCalled();
  });

  it.each([['prosecution'], ['defense']] as const)('a link with a side (%s) goes straight into the investigation on that side', async (side) => {
    auth.set({ id: 'user-1', is_anonymous: true, email: null, user_metadata: {} });
    rememberPendingCase(CASE_ID, side);
    render(<App />);
    expect(await screen.findByText('INVESTIGATION PAGE')).toBeInTheDocument();
    expect(mocks.createSession).toHaveBeenCalledWith(CASE_ID, 'user-1');
    expect(mocks.updateSession).toHaveBeenCalledWith('session-1', expect.objectContaining({
      current_phase: 'investigation',
      session_state: expect.objectContaining({ playerRole: side })
    }));
  });

  it('a signed-out visitor with a side in the link: guest, then straight into the investigation', async () => {
    rememberPendingCase(CASE_ID, 'prosecution');
    auth.signInAsGuest.mockImplementation(async () => {
      act(() => auth.set({ id: 'guest-1', is_anonymous: true, email: null, user_metadata: {} }));
      return { error: null };
    });
    render(<App />);
    const dialog = await screen.findByRole('dialog');
    Array.from(dialog.querySelectorAll('button')).find(b => /guest/i.test(b.textContent ?? ''))!.click();
    expect(await screen.findByText('INVESTIGATION PAGE')).toBeInTheDocument();
    expect(mocks.updateSession).toHaveBeenCalledWith('session-1', expect.objectContaining({
      session_state: expect.objectContaining({ playerRole: 'prosecution' })
    }));
  });
});
