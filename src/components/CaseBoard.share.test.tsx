import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  presets: [] as any[],
  ongoing: [] as any[]
}));

vi.mock('./ScreenShell', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('./CaseWinners', () => ({ default: () => null }));
vi.mock('../lib/database', () => ({
  db: {
    cases: { getPresetCases: () => Promise.resolve(mocks.presets), getPlayStats: () => Promise.resolve({}) },
    sessions: { getOngoingSessions: () => Promise.resolve(mocks.ongoing), getAppealRequests: () => Promise.resolve([]) },
    challenges: { getMyChallenges: () => Promise.resolve([]) },
    invitations: { getInvitationsByUser: () => Promise.resolve([]) },
    coins: { getFeeBoard: () => Promise.resolve({}), getBalance: () => Promise.resolve(0) }
  }
}));

import CaseBoard from './CaseBoard';

const caseRow = (id: string, title: string) => ({ id, title, is_preset: true, defendant_name: 'Pat', description: 'd', status: 'published' });
const A = 'e0000000-0000-4000-8000-000000000001';
const B = 'e0000000-0000-4000-8000-000000000002';

describe('Case board', () => {
  beforeEach(() => {
    mocks.presets = [caseRow(A, 'First Case'), caseRow(B, 'Second Case')];
    mocks.ongoing = [];
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true, writable: true });
  });

  it('puts a share icon on every case and calls the button "Case Brief"', async () => {
    render(<CaseBoard onBack={vi.fn()} initialFilter="new" />);
    await screen.findByText('First Case');
    expect(screen.getAllByRole('button', { name: /share this case/i })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Case Brief' })).toHaveLength(2);
    expect(screen.queryByText('Case Details')).toBeNull();
  });

  it('shares the pressed case, with its own link and a copy button', async () => {
    render(<CaseBoard onBack={vi.fn()} initialFilter="new" />);
    await screen.findByText('Second Case');
    fireEvent.click(screen.getAllByRole('button', { name: /share this case/i })[1]);
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText(/link/i) as HTMLInputElement).value).toBe(`https://www.courtroomgambit.app/case/${B}`);
    expect(within(dialog).getByText(/Second Case/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /copy/i })).toBeInTheDocument();
  });

  it('has the share icon on games in progress too, with a "Continue Case" button', async () => {
    mocks.ongoing = [{ id: 's1', case_id: A, current_phase: 'trial', session_state: {}, updated_at: new Date().toISOString(), cases: caseRow(A, 'First Case') }];
    render(<CaseBoard onBack={vi.fn()} initialFilter="ongoing" />);
    expect(await screen.findByRole('button', { name: 'Continue Case' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /share this case/i })).toHaveLength(1));
  });
});
