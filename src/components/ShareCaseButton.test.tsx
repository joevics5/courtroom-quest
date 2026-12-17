import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ShareCaseButton from './ShareCaseButton';

const ID = 'e0000000-0000-4000-8000-000000000009';
const LINK = `https://www.courtroomgambit.app/case/${ID}`;

function setShare(fn: unknown) {
  Object.defineProperty(navigator, 'share', { value: fn, configurable: true, writable: true });
}

describe('ShareCaseButton', () => {
  beforeEach(() => setShare(undefined));
  afterEach(() => setShare(undefined));

  it('opens the device share sheet with the case link and an actionable line', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    render(<ShareCaseButton caseId={ID} title="The Bake Sale Treasurer" />);
    fireEvent.click(screen.getByRole('button', { name: /share this case/i }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const arg = share.mock.calls[0][0];
    expect(arg.url).toBe(LINK);
    expect(arg.text).toContain('The Bake Sale Treasurer');
    expect(arg.text).toBe('Think you can win “The Bake Sale Treasurer”? Play as defense or prosecution in court.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the link with a Copy button when the browser has no share sheet', () => {
    render(<ShareCaseButton caseId={ID} title="The Bake Sale Treasurer" />);
    fireEvent.click(screen.getByRole('button', { name: /share this case/i }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect((screen.getByLabelText(/link/i) as HTMLInputElement).value).toBe(LINK);
    expect(screen.getByRole('button', { name: /copy/i })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does nothing more when the person closes the share sheet', async () => {
    const share = vi.fn().mockRejectedValue(Object.assign(new Error('closed'), { name: 'AbortError' }));
    setShare(share);
    render(<ShareCaseButton caseId={ID} title="T" />);
    fireEvent.click(screen.getByRole('button', { name: /share this case/i }));
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('falls back to the panel with Copy if sharing fails for another reason', async () => {
    setShare(vi.fn().mockRejectedValue(Object.assign(new Error('nope'), { name: 'NotAllowedError' })));
    render(<ShareCaseButton caseId={ID} title="T" />);
    fireEvent.click(screen.getByRole('button', { name: /share this case/i }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});
