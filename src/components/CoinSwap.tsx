import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { db } from '../lib/database';
import { formatCredits, type CreditStatus, type SwapResult } from '../lib/credits';

interface Props {
  status: CreditStatus;
  /** Called with a fresh status after a swap, so the parent can update what it shows. */
  onSwapped?: (status: CreditStatus | null) => void;
}

/** "Swap 150 coins for 1 credit". The server does the swap in one step and enforces the daily limit. */
export default function CoinSwap({ status, onSwapped }: Props) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Swapping needs an account (a guest's credits don't renew and the server refuses), and credits must be switched on.
  if (!status.enforced || status.tier === 'guest') return null;

  const enough = status.coins >= status.swap_cost;
  const swapsLeft = status.swaps_left;

  const swap = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const result = await db.credits.swapCoins();
    // Whatever happened, look again: the balance and swaps left may have changed.
    const fresh = await db.credits.getStatus().catch(() => null);
    if (result.ok) {
      setDone(t('swap.done', { left: formatCredits(fresh?.remaining ?? status.remaining + 1) }));
    } else {
      const failure = result as Extract<SwapResult, { ok: false }>;
      if (failure.error === 'daily_limit') setError(t('swap.errLimit'));
      else if (failure.error === 'not_enough_coins') setError(t('swap.errCoins', { cost: failure.cost ?? status.swap_cost }));
      else setError(t('swap.errFailed'));
    }
    onSwapped?.(fresh);
    setBusy(false);
  };

  let note: string;
  if (swapsLeft <= 0) note = t('swap.noneLeft');
  else if (!enough) note = t('swap.needMore', { count: status.swap_cost - status.coins, have: status.coins });
  else note = t('swap.have', { count: status.coins, left: swapsLeft });

  return (
    <div className="mb-3 rounded-2xl bg-white/5 border border-white/10 p-3 text-center" data-testid="coin-swap">
      <button
        type="button"
        onClick={swap}
        disabled={busy || !enough || swapsLeft <= 0}
        className="w-full rounded-xl bg-white/15 text-white font-game text-xl py-2 border-b-4 border-white/20 active:translate-y-0.5 active:border-b-2 transition-all disabled:opacity-50"
      >
        {busy ? t('swap.working') : t('swap.button', { cost: status.swap_cost })}
      </button>
      <p className="mt-1.5 text-xs text-white/60">{note}</p>
      {done && <p role="status" className="mt-1.5 text-sm font-bold text-emerald-300">{done}</p>}
      {error && <p role="alert" className="mt-1.5 text-sm text-amber-300">{error}</p>}
    </div>
  );
}
