import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { gameButton } from './ui';
import { db } from '../lib/database';
import { startCheckout, type CreditStatus, type PlanName } from '../lib/credits';
import { PAID_CREDITS, PLAN_ORDER, PLAN_PRICES } from '../lib/plans';
import CoinSwap from './CoinSwap';

interface Props {
  title: string;
  message: string;
  /** Show the plans to choose from (the player has an account). */
  canUpgrade: boolean;
  /** A guest: ask them to make a free account first. */
  needsAccount: boolean;
  /** The player is out of credits: offer to swap coins for one. */
  outOfCredits?: boolean;
  onCreateAccount: () => void;
  onClose: () => void;
  /** Where the Paystack checkout is opened. Replaceable so tests don't navigate. */
  openCheckout?: (url: string) => void;
}


/** Shown when a plan limit stops a trial: out of credits, or a paid length, court or case. Offers Pro and Elite. */
export default function UpgradePrompt({ title, message, canUpgrade, needsAccount, outOfCredits, onCreateAccount, onClose, openCheckout }: Props) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<PlanName | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<CreditStatus | null>(null);

  useEffect(() => {
    if (!outOfCredits && !canUpgrade) return;
    let cancelled = false;
    db.credits.getStatus().then(s => { if (!cancelled) setStatus(s); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [outOfCredits, canUpgrade]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const choose = async (plan: PlanName) => {
    if (busy) return;
    setBusy(plan);
    setError(null);
    const result = await startCheckout(plan);
    if ('url' in result) {
      (openCheckout ?? ((url: string) => window.location.assign(url)))(result.url);
      return; // the page is leaving; keep the button busy
    }
    setBusy(null);
    if (result.error === 'account_required') onCreateAccount();
    else if (result.error === 'already_pro') setError(t('plan.alreadyPro'));
    else if (result.error === 'not_ready') setError(t('plan.notReady'));
    else setError(t('plan.errOpen'));
  };

  // Pro is sold once Live Voice has launched. Until then it is shown as coming soon.
  const available = (plan: PlanName) => plan === 'pro' || status?.live_voice_available === true;
  const perks = (plan: PlanName) => [
    t('plan.perkCredits', { credits: PAID_CREDITS }),
    t('plan.perkSpeak'),
    t('plan.perkLonger'),
    t('plan.perkJury'),
    t('plan.perkCases'),
    t('plan.perkCustom'),
    ...(plan === 'elite' ? [t('plan.perkLive')] : [])
  ];

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="relative w-full max-w-sm max-h-[92vh] overflow-y-auto rounded-3xl bg-[#14161f] border border-white/10 p-6 text-center" onClick={e => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="absolute top-3 right-3 flex items-center justify-center w-10 h-10 rounded-full bg-white/10 text-white touch-manipulation">
          <X className="w-5 h-5" />
        </button>
        <h2 className="logo-gold font-game text-3xl leading-none mb-3 px-8 uppercase">{title}</h2>
        <p className="text-white/75 text-sm leading-relaxed mb-4">{message}</p>

        {canUpgrade && (
          <div className="mb-4 space-y-3 text-left" aria-label={t('plan.includes')}>
            {PLAN_ORDER.map(plan => (
              <section key={plan} className={`rounded-2xl border p-4 ${plan === 'elite' ? 'border-[#FFD43B]/60 bg-[#FFD43B]/5' : 'border-white/15 bg-white/5'}`}>
                <div className="flex items-baseline justify-between gap-2 mb-2">
                  <h3 className="font-game text-2xl text-white leading-none">{t(`plan.${plan}`)}</h3>
                  <p className="text-sm font-bold text-[#FFD43B]">{t('plan.perMonth', { price: PLAN_PRICES[plan] })}</p>
                </div>
                <ul className="mb-3 space-y-1 text-sm text-white/85">
                  {perks(plan).map(perk => (
                    <li key={perk} className="flex items-start gap-2">
                      <span className="flex-none mt-1.5 w-1.5 h-1.5 rounded-full bg-[#FFD43B]" aria-hidden="true" />
                      {perk}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => choose(plan)}
                  disabled={!!busy || !available(plan)}
                  className={`${gameButton(plan === 'elite' ? 'gold' : 'outline', 'sm')} w-full disabled:opacity-60`}
                >
                  {!available(plan) ? t('plan.comingSoon') : busy === plan ? t('plan.openingPayment') : t(`plan.get_${plan}`)}
                </button>
              </section>
            ))}
          </div>
        )}

        {error && <p role="alert" className="mb-3 text-sm text-amber-300">{error}</p>}

        {outOfCredits && status && <CoinSwap status={status} onSwapped={s => { if (s) setStatus(s); }} />}

        {needsAccount && (
          <button type="button" onClick={onCreateAccount} className={`${gameButton('gold', 'md')} w-full mb-2`}>{t('plan.createAccount')}</button>
        )}
        <button type="button" onClick={onClose} className="w-full py-2 text-sm text-white/55 active:text-white">{t('ui.maybeLater')}</button>
      </div>
    </div>,
    document.body
  );
}
