import { useEffect, useState } from 'react';
import { db } from '../lib/database';
import { comesBackText, creditsLeftLabel, openManageSubscription, type CreditStatus } from '../lib/credits';
import UpgradePrompt from './UpgradePrompt';

const PANEL = 'rounded-3xl bg-black/65 border border-white/15 p-5 backdrop-blur-sm';
const GOLD_BUTTON = 'w-full rounded-xl bg-[#FFD43B] text-black font-game text-2xl py-2.5 border-b-[5px] border-[#B8860B] active:translate-y-1 active:border-b-2 transition-all disabled:opacity-60';

interface Props {
  /** For a guest: opens the free account sign-up. */
  onCreateAccount?: () => void;
  /** Where Paystack's subscription page is opened. Replaceable so tests don't navigate. */
  openUrl?: (url: string) => void;
}

/** Settings: which plan the player is on, what is left, and the way to upgrade or manage it. Hidden while credits are off. */
export default function PlanCard({ onCreateAccount, openUrl }: Props) {
  const [status, setStatus] = useState<CreditStatus | null>(null);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    db.credits.getStatus().then(s => { if (!cancelled) setStatus(s); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  if (!status || !status.enforced) return null;

  const manage = async () => {
    if (opening) return;
    setOpening(true);
    setError(null);
    const url = await openManageSubscription();
    setOpening(false);
    if (!url) { setError("We couldn't open your subscription page. Please try again."); return; }
    (openUrl ?? ((u: string) => window.open(u, '_blank', 'noopener')))(url);
  };

  const tier = status.tier;
  const back = comesBackText(status.resets_at);

  return (
    <div className={PANEL} data-testid="plan-card">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h2 className="font-game text-3xl text-white leading-none">YOUR PLAN</h2>
        <span className={`rounded-full px-3 py-0.5 text-xs font-black tracking-wider ${tier === 'pro' ? 'bg-[#FFD43B] text-black' : 'bg-white/15 text-white'}`}>
          {tier === 'pro' ? 'PRO' : tier === 'guest' ? 'GUEST' : 'FREE'}
        </span>
      </div>
      <p className="text-[#FFD43B] text-sm font-bold">{creditsLeftLabel(status)}</p>
      <p className="text-sm text-white/60 mb-4">
        {tier === 'guest'
          ? "Guest credits don't renew. Create a free account to get 2 every day."
          : tier === 'pro'
            ? `Your 100 monthly credits renew ${back}.`
            : `Your free credits come back ${back || 'tomorrow'}.`}
      </p>

      {error && <p role="alert" className="mb-3 text-sm text-amber-300">{error}</p>}

      {tier === 'guest' && (
        <button type="button" onClick={onCreateAccount} className={GOLD_BUTTON}>CREATE A FREE ACCOUNT</button>
      )}
      {tier === 'free' && (
        <button type="button" onClick={() => setShowUpgrade(true)} className={GOLD_BUTTON}>GO PRO</button>
      )}
      {tier === 'pro' && (
        <button type="button" onClick={manage} disabled={opening} className={GOLD_BUTTON}>
          {opening ? 'OPENING…' : 'MANAGE SUBSCRIPTION'}
        </button>
      )}

      {showUpgrade && (
        <UpgradePrompt
          title="GO PRO"
          message="Longer trials, jury trials, hard and famous cases, and more credits every month."
          canUpgrade
          needsAccount={false}
          onCreateAccount={() => { setShowUpgrade(false); onCreateAccount?.(); }}
          onClose={() => setShowUpgrade(false)}
        />
      )}
    </div>
  );
}
