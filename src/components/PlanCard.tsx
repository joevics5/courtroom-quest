import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { db } from '../lib/database';
import { comesBackText, creditsLeftLabel, openManageSubscription, type CreditStatus } from '../lib/credits';
import UpgradePrompt from './UpgradePrompt';
import CoinSwap from './CoinSwap';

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
  const back = comesBackText(status.resets_at);

  return (
    <div className={PANEL} data-testid="plan-card">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h2 className="font-game text-3xl text-white leading-none">{t('plan.title')}</h2>
        <span className={`rounded-full px-3 py-0.5 text-xs font-black tracking-wider ${tier === 'pro' ? 'bg-[#FFD43B] text-black' : 'bg-white/15 text-white'}`}>
          {t(`plan.${tier}`)}
        </span>
      </div>
      <p className="text-[#FFD43B] text-sm font-bold">{creditsLeftLabel(status)}</p>
      <p className="text-sm text-white/60 mb-4">
        {tier === 'guest'
          ? t('plan.guestNote')
          : tier === 'pro'
            ? t('plan.proNote', { back })
            : t('plan.freeNote', { back: back || t('credits.tomorrow') })}
      </p>

      <CoinSwap status={status} onSwapped={s => { if (s) setStatus(s); }} />

      {error && <p role="alert" className="mb-3 text-sm text-amber-300">{error}</p>}

      {tier === 'guest' && (
        <button type="button" onClick={onCreateAccount} className={GOLD_BUTTON}>{t('plan.createAccount')}</button>
      )}
      {tier === 'free' && (
        <button type="button" onClick={() => setShowUpgrade(true)} className={GOLD_BUTTON}>{t('plan.goPro')}</button>
      )}
      {tier === 'pro' && (
        <button type="button" onClick={manage} disabled={opening} className={GOLD_BUTTON}>
          {opening ? t('plan.opening') : t('plan.manage')}
        </button>
      )}

      {showUpgrade && (
        <UpgradePrompt
          title={t('plan.goPro')}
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
