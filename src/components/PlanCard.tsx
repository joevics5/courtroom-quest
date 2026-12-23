import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { db } from '../lib/database';
import { comesBackText, creditsLeftLabel, openManageSubscription, type CreditStatus } from '../lib/credits';
import UpgradePrompt from './UpgradePrompt';
import CoinSwap from './CoinSwap';
import { FREE_CREDITS, GUEST_CREDITS, PAID_CREDITS } from '../lib/plans';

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
  const { t } = useTranslation();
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
    if (!url) { setError(t('plan.errManage')); return; }
    (openUrl ?? ((u: string) => window.open(u, '_blank', 'noopener')))(url);
  };

  const tier = status.tier;
  const paid = tier === 'pro'; // either paid plan
  const label = status.plan ?? tier; // guest | free | pro | elite
  const back = comesBackText(status.resets_at);

  return (
    <div className={PANEL} data-testid="plan-card">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h2 className="font-game text-3xl text-white leading-none">{t('plan.title')}</h2>
        <span className={`rounded-full px-3 py-0.5 text-xs font-black tracking-wider ${paid ? 'bg-[#FFD43B] text-black' : 'bg-white/15 text-white'}`}>
          {t(`plan.${label}`)}
        </span>
      </div>
      <p className="text-[#FFD43B] text-sm font-bold">{creditsLeftLabel(status)}</p>
      <p className="text-sm text-white/60 mb-4">
        {tier === 'guest'
          ? t('plan.guestNote', { credits: FREE_CREDITS })
          : paid
            ? t('plan.paidNote', { credits: PAID_CREDITS, back })
            : t('plan.freeNote', { credits: FREE_CREDITS, back: back || t('credits.nextMonth') })}
      </p>
      <ul className="mb-4 space-y-1 text-sm text-white/80">
        <li><span className="font-bold text-white">{t('plan.speakName')}</span> · {t('plan.speakDesc')}</li>
        {status.live_voice && <li><span className="font-bold text-white">{t('plan.liveName')}</span> · {t('plan.liveDesc')}</li>}
      </ul>

      <CoinSwap status={status} onSwapped={s => { if (s) setStatus(s); }} />

      {error && <p role="alert" className="mb-3 text-sm text-amber-300">{error}</p>}

      {tier === 'guest' && (
        <button type="button" onClick={onCreateAccount} className={GOLD_BUTTON}>{t('plan.createAccount')}</button>
      )}
      {tier === 'free' && (
        <button type="button" onClick={() => setShowUpgrade(true)} className={GOLD_BUTTON}>{t('plan.seePlans')}</button>
      )}
      {paid && (
        <button type="button" onClick={manage} disabled={opening} className={GOLD_BUTTON}>
          {opening ? t('plan.opening') : t('plan.manage')}
        </button>
      )}

      {showUpgrade && (
        <UpgradePrompt
          title={t('plan.upgradeTitle')}
          message={t('plan.upgradeMsg')}
          canUpgrade
          needsAccount={false}
          onCreateAccount={() => { setShowUpgrade(false); onCreateAccount?.(); }}
          onClose={() => setShowUpgrade(false)}
        />
      )}
    </div>
  );
}
