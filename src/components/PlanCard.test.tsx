import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { getStatus, openManageSubscription, startCheckout } = vi.hoisted(() => ({
  getStatus: vi.fn(), openManageSubscription: vi.fn(), startCheckout: vi.fn()
}));
vi.mock('../lib/database', () => ({ db: { credits: { getStatus } } }));
vi.mock('../lib/credits', async () => ({ ...(await vi.importActual<typeof import('../lib/credits')>('../lib/credits')), openManageSubscription, startCheckout }));

import PlanCard from './PlanCard';

const base = {
  enforced: true, tier: 'free', plan: null, live_voice: false, live_voice_available: false, allowance: 10, allowance_used: 8.5, allowance_left: 1.5, bonus: 0, remaining: 1.5, resets_at: null,
  allowed_minutes: [5, 10], jury_allowed: false, all_cases_allowed: false, costs: {}, coins: 0, swap_cost: 150, swaps_left: 2
};

beforeEach(() => { getStatus.mockReset(); openManageSubscription.mockReset(); startCheckout.mockReset(); });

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

  it('free: shows the credits left and offers the plans', async () => {
    getStatus.mockResolvedValue({ ...base, resets_at: new Date(Date.now() + 3 * 3600_000 + 60_000).toISOString() });
    render(<PlanCard />);
    expect(await screen.findByText('FREE')).toBeInTheDocument();
    expect(screen.getByText('1.5 credits left this month')).toBeInTheDocument();
    expect(screen.getByText(/Speak Your Case/)).toBeInTheDocument();
    expect(screen.queryByText(/Live Voice/)).toBeNull();
    expect(screen.getByText(/10 free credits renew in 3 hours/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'SEE PLANS' }));
    expect(screen.getByRole('dialog', { name: 'CHOOSE YOUR PLAN' })).toBeInTheDocument();
  });

  it('guest: asks for a free account', async () => {
    getStatus.mockResolvedValue({ ...base, tier: 'guest', allowance: 1, allowance_left: 1, remaining: 1, allowed_minutes: [5] });
    const onCreateAccount = vi.fn();
    render(<PlanCard onCreateAccount={onCreateAccount} />);
    expect(await screen.findByText('GUEST')).toBeInTheDocument();
    expect(screen.getByText('1 of 1 credit left')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'CREATE A FREE ACCOUNT' }));
    expect(onCreateAccount).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'SEE PLANS' })).toBeNull();
  });

  it('paid: shows the plan name and the monthly credits, and opens the subscription page', async () => {
    getStatus.mockResolvedValue({ ...base, tier: 'pro', plan: 'pro', allowance: 60, remaining: 74, resets_at: new Date(Date.now() + 20 * 86400_000).toISOString(), allowed_minutes: [5, 10, 20, 30], jury_allowed: true });
    openManageSubscription.mockResolvedValue('https://paystack.com/manage/abc');
    const openUrl = vi.fn();
    render(<PlanCard openUrl={openUrl} />);
    expect(await screen.findByText('PRO')).toBeInTheDocument();
    expect(screen.getByText('74 credits left this month')).toBeInTheDocument();
    expect(screen.getByText(/Your 60 monthly credits renew/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'MANAGE SUBSCRIPTION' }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith('https://paystack.com/manage/abc'));
  });

  it('elite: shows Live Voice once it is on for the player', async () => {
    getStatus.mockResolvedValue({ ...base, tier: 'pro', plan: 'elite', live_voice: true, live_voice_available: true, allowance: 60, remaining: 40, resets_at: new Date(Date.now() + 5 * 86400_000).toISOString() });
    render(<PlanCard openUrl={vi.fn()} />);
    expect(await screen.findByText('ELITE')).toBeInTheDocument();
    expect(screen.getByText(/Live Voice/)).toBeInTheDocument();
  });

  it('paid: says so when the subscription page cannot be opened', async () => {
    getStatus.mockResolvedValue({ ...base, tier: 'pro', plan: 'elite', allowance: 60, remaining: 40 });
    openManageSubscription.mockResolvedValue(null);
    render(<PlanCard openUrl={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'MANAGE SUBSCRIPTION' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't open your subscription page");
  });
});
