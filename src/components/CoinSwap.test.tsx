import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CoinSwap from './CoinSwap';
import { db } from '../lib/database';
import type { CreditStatus } from '../lib/credits';

vi.mock('../lib/database', () => ({
  db: { credits: { swapCoins: vi.fn(), getStatus: vi.fn() } }
}));

const status = (over: Partial<CreditStatus> = {}): CreditStatus => ({
  enforced: true, tier: 'free', plan: null, live_voice: false, live_voice_available: false, allowance: 2, allowance_used: 2, allowance_left: 0, bonus: 0, remaining: 0, resets_at: null,
  allowed_minutes: [5, 10], jury_allowed: false, all_cases_allowed: false, costs: {}, coins: 200, swap_cost: 150, swaps_left: 2, ...over
});

beforeEach(() => vi.clearAllMocks());

describe('CoinSwap', () => {
  it('shows nothing while credits are switched off', () => {
    const { container } = render(<CoinSwap status={status({ enforced: false })} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows nothing for a guest, who cannot swap', () => {
    const { container } = render(<CoinSwap status={status({ tier: 'guest' })} />);
    expect(container.firstChild).toBeNull();
  });

  it('disables the button when the player has too few coins', () => {
    render(<CoinSwap status={status({ coins: 100 })} />);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('disables the button when no swaps are left today', () => {
    render(<CoinSwap status={status({ swaps_left: 0 })} />);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('swaps, reports the new balance and refreshes the status', async () => {
    (db.credits.swapCoins as any).mockResolvedValue({ ok: true, coinsSpent: 150, coinsLeft: 50, swapsLeft: 1 });
    (db.credits.getStatus as any).mockResolvedValue(status({ coins: 50, swaps_left: 1, remaining: 1 }));
    const onSwapped = vi.fn();
    render(<CoinSwap status={status()} onSwapped={onSwapped} />);
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
    expect(db.credits.swapCoins).toHaveBeenCalledTimes(1);
    expect(onSwapped).toHaveBeenCalledWith(expect.objectContaining({ coins: 50 }));
  });

  it('shows the server refusal', async () => {
    (db.credits.swapCoins as any).mockResolvedValue({ ok: false, error: 'daily_limit' });
    (db.credits.getStatus as any).mockResolvedValue(status({ swaps_left: 0 }));
    render(<CoinSwap status={status()} />);
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });
});
