import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const mocks = vi.hoisted(() => ({ fetchPublicCase: vi.fn() }));
vi.mock('./ScreenShell', () => ({
  default: ({ title, children, onBack }: { title: string; children: React.ReactNode; onBack?: () => void }) =>
    <div><h1>{title}</h1>{onBack && <button onClick={onBack}>back</button>}{children}</div>
}));
vi.mock('../lib/caseLink', async () => ({ ...(await vi.importActual<typeof import('../lib/caseLink')>('../lib/caseLink')), fetchPublicCase: mocks.fetchPublicCase }));

import CasePage from './CasePage';
import { readPendingCase } from '../lib/caseLink';

const ID = 'e0000000-0000-4000-8000-000000000009';
const data = {
  case: { id: ID, title: 'The Bake Sale Treasurer', subtitle: null, description: 'Money went missing.', case_type: 'fraud', difficulty: 'easy', jurisdiction: null, court_type: null, location: 'Ohio', time_period: null, estimated_minutes: 10, defendant_name: 'Pat', image_url: null, versus: 'State v. Pat', case_category: null, is_famous: false, requested_relief: { primary: 'Conviction' } },
  witnesses: [{ id: 'w1', name: 'Dana Reyes', role: 'Treasurer', age: 41, occupation: 'Accountant', relationship: 'Pat\'s colleague', background: 'Ran the books.', base_testimony: 'I counted $400 on Friday.', photo_url: null }],
  evidence: [{ id: 'e1', exhibit_label: 'Exhibit A', title: 'Cash box ledger', description: 'A paper ledger.', evidence_type: 'documents', content: 'Fri: $400', file_url: null }]
};

function Home() {
  const state = useLocation().state as { pendingCase?: unknown } | null;
  return <div>app home <span data-testid="carried">{JSON.stringify(state?.pendingCase ?? null)}</span></div>;
}

function open(path = `/case/${ID}`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/case/:caseId" element={<CasePage />} />
        <Route path="/" element={<Home />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('CasePage', () => {
  beforeEach(() => { window.localStorage.clear(); mocks.fetchPublicCase.mockReset(); });

  it('shows the description and lists witnesses and evidence, with their details closed until tapped', async () => {
    mocks.fetchPublicCase.mockResolvedValue(data);
    open();
    expect(await screen.findByText('Money went missing.')).toBeInTheDocument();
    const witness = screen.getByRole('button', { name: /Dana Reyes/ });
    const exhibit = screen.getByRole('button', { name: /Cash box ledger/ });
    expect(witness).toHaveAttribute('aria-expanded', 'false');
    expect(exhibit).toHaveAttribute('aria-expanded', 'false');
    // Closed: neither the statement nor the evidence text is on the page yet.
    expect(screen.queryByText('I counted $400 on Friday.')).toBeNull();
    expect(screen.queryByText('Fri: $400')).toBeNull();

    fireEvent.click(witness);
    expect(witness).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('I counted $400 on Friday.')).toBeInTheDocument();
    expect(screen.getByText('Ran the books.')).toBeInTheDocument();
    expect(screen.queryByText('Fri: $400')).toBeNull();

    fireEvent.click(exhibit);
    expect(screen.getByText('Fri: $400')).toBeInTheDocument();
    expect(screen.getByText('A paper ledger.')).toBeInTheDocument();
    // Opening one does not close the other, and tapping again closes it.
    expect(screen.getByText('I counted $400 on Friday.')).toBeInTheDocument();
    fireEvent.click(witness);
    expect(screen.queryByText('I counted $400 on Friday.')).toBeNull();
  });

  it('does not show the difficulty / type / time / place chips', async () => {
    mocks.fetchPublicCase.mockResolvedValue(data);
    open();
    await screen.findByText('Money went missing.');
    for (const chip of ['Easy', 'Fraud', '10 min', 'Ohio']) expect(screen.queryByText(chip)).toBeNull();
    expect(screen.getByText('State v. Pat')).toBeInTheDocument();
  });

  it('has a Share button that shares the case link', async () => {
    mocks.fetchPublicCase.mockResolvedValue(data);
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true });
    open();
    await screen.findByText('Money went missing.');
    fireEvent.click(screen.getByRole('button', { name: /share this case/i }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0].url).toBe(`https://www.courtroomgambit.app/case/${ID}`);
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true, writable: true });
  });

  it('remembers the case and hands over to the app when Play is pressed', async () => {
    mocks.fetchPublicCase.mockResolvedValue(data);
    open();
    await screen.findByText('Money went missing.');
    fireEvent.click(screen.getAllByRole('button', { name: /PLAY THIS CASE/i })[0]);
    expect(readPendingCase()).toEqual({ id: ID, side: null });
    expect(await screen.findByText('app home')).toBeInTheDocument();
  });

  it('with ?side=prosecute the button says so and Play remembers that side', async () => {
    mocks.fetchPublicCase.mockResolvedValue(data);
    open(`/case/${ID}?side=prosecute`);
    await screen.findByText('Money went missing.');
    const play = screen.getAllByRole('button', { name: /PLAY AS PROSECUTION/i })[0];
    expect(screen.queryByRole('button', { name: /PLAY THIS CASE/i })).toBeNull();
    fireEvent.click(play);
    expect(readPendingCase()).toEqual({ id: ID, side: 'prosecution' });
  });

  it('with ?side=defend, and a way to take the other side instead', async () => {
    mocks.fetchPublicCase.mockResolvedValue(data);
    open(`/case/${ID}?side=defend`);
    await screen.findByText('Money went missing.');
    expect(screen.getAllByRole('button', { name: /PLAY AS DEFENSE/i }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: /play as the prosecution/i })[0]);
    expect(readPendingCase()).toEqual({ id: ID, side: 'prosecution' });
  });

  it('ignores a side it does not know', async () => {
    mocks.fetchPublicCase.mockResolvedValue(data);
    open(`/case/${ID}?side=banana`);
    await screen.findByText('Money went missing.');
    expect(screen.getAllByRole('button', { name: /PLAY THIS CASE/i }).length).toBeGreaterThan(0);
  });

  it('also carries the case in the page change, in case the browser cannot save it', async () => {
    mocks.fetchPublicCase.mockResolvedValue(data);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('private mode'); });
    open(`/case/${ID}?side=defend`);
    await screen.findByText('Money went missing.');
    fireEvent.click(screen.getAllByRole('button', { name: /PLAY AS DEFENSE/i })[0]);
    expect(JSON.parse((await screen.findByTestId('carried')).textContent!)).toEqual({ id: ID, side: 'defense' });
    setItem.mockRestore();
  });

  it('says so when the case is not available, and never calls the server for a bad id', async () => {
    mocks.fetchPublicCase.mockResolvedValue(null);
    open();
    expect(await screen.findByText(/isn't available/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /PLAY THIS CASE/i })).toBeNull();
  });

  it('offers a retry when loading fails', async () => {
    mocks.fetchPublicCase.mockRejectedValue(new Error('down'));
    open();
    await waitFor(() => expect(screen.getByText(/Couldn't load the case/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /TRY AGAIN/i })).toBeInTheDocument();
  });
});
