import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { getStatus, openManageSubscription, startProCheckout } = vi.hoisted(() => ({
  getStatus: vi.fn(), openManageSubscription: vi.fn(), startProCheckout: vi.fn()
}));
vi.mock('../lib/database', () => ({ db: { credits: { getStatus } } }));
vi.mock('../lib/credits', async () => ({ ...(await vi.importActual<typeof import('../lib/credits')>('../lib/credits')), openManageSubscription, startProCheckout }));

import PlanCard from './PlanCard';

const base = {
  enforced: true, tier: 'free', allowance: 2, allowance_used: 0.5, allowance_left: 1.5, bonus: 0, remaining: 1.5, resets_at: null,
  allowed_minutes: [5, 10], jury_allowed: false, all_cases_allowed: false, costs: {}, coins: 0, swap_cost: 150, swaps_left: 2
};

beforeEach(() => { getStatus.mockReset(); openManageSubscription.mockReset(); startProCheckout.mockReset(); });

describe('PlanCard', () => {
  it('shows nothing while credits are switched off or the plan cannot be read', async () => {
    getStatus.mockResolvedValue({ ...base, enforced: false });
    const { container } = render(<PlanCard />);
    await waitFor(() => expect(getStatus).toHaveBeenCalled());
    expect(container.textContent).toBe('');
    getStatus.mockResolvedValue(null);
    const second = render(<PlanCard />);
    await waitFor(() => expect(getStatus).toHaveBeenCalledTimes(2));
    expect(second.container.textContent).toBe('');
  });

  it('free: shows the credits left and offers Pro', async () => {
    getStatus.mockResolvedValue({ ...base, resets_at: new Date(Date.now() + 3 * 3600_000 + 60_000).toISOString() });
    render(<PlanCard />);
    expect(await screen.findByText('FREE')).toBeInTheDocument();
    expect(screen.getByText('1.5 credits left today')).toBeInTheDocument();
    expect(screen.getByText(/come back in 3 hours/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'GO PRO' }));
    expect(screen.getByRole('dialog', { name: 'GO PRO' })).toBeInTheDocument();
  });

  it('guest: asks for a free account', async () => {
    getStatus.mockResolvedValue({ ...base, tier: 'guest', allowance: 3, remaining: 2 });
    const onCreateAccount = vi.fn();
    render(<PlanCard onCreateAccount={onCreateAccount} />);
    expect(await screen.findByText('GUEST')).toBeInTheDocument();
    expect(screen.getByText('2 of 3 credits left')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'CREATE A FREE ACCOUNT' }));
    expect(onCreateAccount).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'GO PRO' })).toBeNull();
  });

  it('pro: shows the monthly credits and opens the subscription page', async () => {
    getStatus.mockResolvedValue({ ...base, tier: 'pro', allowance: 100, remaining: 74, resets_at: new Date(Date.now() + 20 * 86400_000).toISOString(), allowed_minutes: [5, 10, 20, 30], jury_allowed: true });
    openManageSubscription.mockResolvedValue('https://paystack.com/manage/abc');
    const openUrl = vi.fn();
    render(<PlanCard openUrl={openUrl} />);
    expect(await screen.findByText('PRO')).toBeInTheDocument();
    expect(screen.getByText('74 credits left this month')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'MANAGE SUBSCRIPTION' }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith('https://paystack.com/manage/abc'));
  });

  it('pro: says so when the subscription page cannot be opened', async () => {
    getStatus.mockResolvedValue({ ...base, tier: 'pro', allowance: 100, remaining: 74 });
    openManageSubscription.mockResolvedValue(null);
    render(<PlanCard openUrl={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'MANAGE SUBSCRIPTION' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't open your subscription page");
  });
});
