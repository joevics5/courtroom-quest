import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Share2, X } from 'lucide-react';
import ShareLinkBox from './ShareLinkBox';
import { gameButton } from './ui';
import { buildCaseLink, caseShareText } from '../lib/caseLink';

interface Props {
  caseId: string;
  title: string;
  className?: string;
  /** 'icon' (default): a small icon, as on the case board. 'button': a full-width labelled button. */
  variant?: 'icon' | 'button';
}

/**
 * A share icon for one case. It shares the case's public link (/case/<id>) with a line that tells the
 * other person what to do. On a phone that opens the device's own share sheet (which has Copy link);
 * where the browser has no share sheet, a small panel with the link and a Copy button opens instead.
 */
export default function ShareCaseButton({ caseId, title, className = '', variant = 'icon' }: Props) {
  const { t } = useTranslation();
  const [panelOpen, setPanelOpen] = useState(false);
  const link = buildCaseLink(caseId);
  const text = caseShareText(title);

  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanelOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen]);

  const share = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function') {
      try {
        await (navigator as any).share({ title, text, url: link });
        return;
      } catch (err) {
        // Closing the share sheet is not an error; anything else falls back to the panel with Copy.
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    setPanelOpen(true);
  };

  return (
    <>
      {variant === 'button' ? (
        <button
          type="button"
          onClick={share}
          className={`${gameButton('ghost', 'md')} w-full flex items-center justify-center gap-2 ${className}`}
        >
          <Share2 className="w-5 h-5" aria-hidden="true" /> {t('casePage.share')}
        </button>
      ) : (
        <button
          type="button"
          onClick={share}
          className={`flex-none p-2 text-white/55 hover:text-[#FFD43B] hover:bg-[#FFD43B]/10 rounded-lg transition-colors ${className}`}
          title={t('board.shareCase')}
          aria-label={t('board.shareCase')}
        >
          <Share2 className="w-5 h-5" aria-hidden="true" />
        </button>
      )}

      {panelOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4"
          onClick={() => setPanelOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('board.shareCase')}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#14141f] border border-white/15 p-5"
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <h2 className="font-game text-2xl text-white leading-tight">{t('board.shareCase')}</h2>
              <button type="button" onClick={() => setPanelOpen(false)} aria-label={t('common.close', { defaultValue: 'Close' })} className="p-1 text-white/60 hover:text-white">
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-white/75 leading-relaxed mb-4">{text}</p>
            <ShareLinkBox link={link} shareText={text} />
          </div>
        </div>
      )}
    </>
  );
}
