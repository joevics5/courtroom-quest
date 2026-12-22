import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { startCheckout, getStatus } = vi.hoisted(() => ({ startCheckout: vi.fn(), getStatus: vi.fn() }));
vi.mock('../lib/credits', async () => ({ ...(await vi.importActual<typeof import('../lib/credits')>('../lib/credits')), startCheckout }));
vi.mock('../lib/database', () => ({ db: { credits: { getStatus, swapCoins: vi.fn() } } }));

import UpgradePrompt from './UpgradePrompt';

const status = (over: Record<string, unknown> = {}) => ({
  enforced: true, tier: 'free', plan: null, live_voice: false, live_voice_available: false, allowance: 10, allowance_used: 10, allowance_left: 0, bonus: 0, remaining: 0, resets_at: null,
  allowed_minutes: [5, 10], jury_allowed: false, all_cases_allowed: false, costs: {}, coins: 300, swap_cost: 150, swaps_left: 2, ...over
});

const setup = (over: Partial<React.ComponentProps<typeof UpgradePrompt>> = {}) => {
  const props = { title: 'OUT OF CREDITS', message: 'Come back next month.', canUpgrade: true, needsAccount: false, onCreateAccount: vi.fn(), onClose: vi.fn(), openCheckout: vi.fn(), ...over };
  render(<UpgradePrompt {...props} />);
  return props;
};

describe('UpgradePrompt', () => {
  beforeEach(() => {
    startCheckout.mockReset();
    getStatus.mockReset().mockResolvedValue(status());
  });

  it('shows Basic and Pro with their prices and what each includes', () => {
    setup();
    const plans = screen.getByLabelText('Plans');
    expect(within(plans).getByText('BASIC')).toBeInTheDocument();
    expect(within(plans).getByText('$5.99 / month')).toBeInTheDocument();
    expect(within(plans).getByText('PRO')).toBeInTheDocument();
    expect(within(plans).getByText('$10.99 / month')).toBeInTheDocument();
    expect(within(plans).getAllByText('60 credits every month')).toHaveLength(2);
    expect(within(plans).getAllByText(/Speak Your Case/)).toHaveLength(2);
    // Live Voice is only part of Pro.
    expect(within(plans).getAllByText(/Live Voice/)).toHaveLength(1);
  });

  it('opens the payment page for Basic', async () => {
    startCheckout.mockResolvedValue({ url: 'https://checkout.paystack.com/abc' });
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'GET BASIC' }));
    await waitFor(() => expect(props.openCheckout).toHaveBeenCalledWith('https://checkout.paystack.com/abc'));
    expect(startCheckout).toHaveBeenCalledWith('basic');
  });

  it('keeps Pro as "coming soon" until Live Voice has launched, then sells it', async () => {
    startCheckout.mockResolvedValue({ url: 'https://checkout.paystack.com/pro' });
    const props = setup();
    const soon = await screen.findByRole('button', { name: 'COMING SOON' });
    expect(soon).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'GET PRO' })).toBeNull();
  });

  it('sells Pro once Live Voice is available', async () => {
    getStatus.mockResolvedValue(status({ live_voice_available: true }));
    startCheckout.mockResolvedValue({ url: 'https://checkout.paystack.com/pro' });
    const props = setup();
    const button = await screen.findByRole('button', { name: 'GET PRO' });
    fireEvent.click(button);
    await waitFor(() => expect(props.openCheckout).toHaveBeenCalledWith('https://checkout.paystack.com/pro'));
    expect(startCheckout).toHaveBeenCalledWith('pro');
  });

  it('sends a guest to make an account, even if the server says an account is needed', async () => {
    startCheckout.mockResolvedValue({ error: 'account_required' });
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'GET BASIC' }));
    await waitFor(() => expect(props.onCreateAccount).toHaveBeenCalled());
  });

  it('says so when payments are not open yet or something went wrong, and lets the player try again', async () => {
    startCheckout.mockResolvedValueOnce({ error: 'not_ready' });
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'GET BASIC' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Payments are not open yet');
    startCheckout.mockResolvedValueOnce({ error: 'failed' });
    fireEvent.click(screen.getByRole('button', { name: 'GET BASIC' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("couldn't open the payment page"));
  });

  it('shows only the account button for a guest and no plans', () => {
    setup({ canUpgrade: false, needsAccount: true });
    expect(screen.getByRole('button', { name: 'CREATE A FREE ACCOUNT' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'GET BASIC' })).toBeNull();
    expect(screen.queryByLabelText('Plans')).toBeNull();
  });

  it('closes from Maybe later, the X and Escape', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Maybe later' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(3);
  });

  it('offers a coin swap only when the player is out of credits', async () => {
    const { unmount } = render(<UpgradePrompt title="T" message="m" canUpgrade needsAccount={false} outOfCredits onCreateAccount={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByTestId('coin-swap')).toBeInTheDocument();
    unmount();
    render(<UpgradePrompt title="T" message="m" canUpgrade needsAccount={false} onCreateAccount={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByTestId('coin-swap')).toBeNull();
  });
});
