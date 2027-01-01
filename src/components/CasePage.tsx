import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronDown, FileText, Play, User } from 'lucide-react';
import ScreenShell from './ScreenShell';
import ShareCaseButton from './ShareCaseButton';
import { PANEL, PANEL_SOFT, gameButton } from './ui';
import { parseFileUrls, isImageUrl } from '../lib/caseImages';
import { fetchPublicCase, isCaseId, parseSide, rememberPendingCase, type CaseSide, type PublicCase } from '../lib/caseLink';

const HEADING = 'text-[11px] font-black tracking-widest text-[#FFD43B] mb-1.5';
/** A section that stays closed until it is tapped (several can be open at once). */
function Accordion({ id, header, children }: { id: string; header: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <article className={`${PANEL_SOFT} overflow-hidden`}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-controls={`panel-${id}`}
        id={`head-${id}`}
        className="w-full flex items-center gap-3 p-4 text-start"
      >
        <div className="flex-1 min-w-0">{header}</div>
        <ChevronDown className={`w-5 h-5 flex-none text-[#FFD43B] transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={`panel-${id}`} role="region" aria-labelledby={`head-${id}`} className="px-4 pb-4 -mt-1">
          {children}
        </div>
      )}
    </article>
  );
}

const formatType = (type: string) => type.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/**
 * The public page of a case (/case/<id>): anyone with the link can read the description, the witnesses and
 * their statements and the evidence, then press Play. Nothing here needs an account.
 */
export default function CasePage() {
  const { t } = useTranslation();
  const { caseId = '' } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // ?side=prosecute or ?side=defend (from a blog button, say): Play then goes straight in on that side.
  const side = parseSide(searchParams.get('side'));
  const [data, setData] = useState<PublicCase | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');

  useEffect(() => {
    if (!isCaseId(caseId)) { setState('missing'); return; }
    let cancelled = false;
    setState('loading');
    fetchPublicCase(caseId)
      .then(result => {
        if (cancelled) return;
        if (!result) { setState('missing'); return; }
        setData(result);
        setState('ready');
        document.title = `${result.case.title} · Courtroom Gambit`;
      })
      .catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; };
  }, [caseId]);

  const goHome = () => navigate('/');

  // Play: remember the case and hand over to the app, which asks "guest or sign up" if needed and opens it.
  const play = (chosen: CaseSide | null = side) => {
    rememberPendingCase(caseId, chosen);
    navigate('/', { state: { pendingCase: { id: caseId, side: chosen } } });
  };
  const sideName = (s: CaseSide) => t(s === 'prosecution' ? 'roles.prosecution' : 'roles.defense');

  if (state !== 'ready' || !data) {
    return (
      <ScreenShell title={t('casePage.title')} onBack={goHome}>
        <div className={`${PANEL} text-center`} role={state === 'loading' ? 'status' : undefined}>
          <p className="text-white/80">
            {state === 'loading' ? t('casePage.loading') : state === 'error' ? t('casePage.error') : t('casePage.notFound')}
          </p>
          {state !== 'loading' && (
            <button type="button" onClick={state === 'error' ? () => window.location.reload() : goHome} className={`${gameButton('gold', 'md')} mt-4`}>
              {state === 'error' ? t('casePage.retry') : t('casePage.browse')}
            </button>
          )}
        </div>
      </ScreenShell>
    );
  }

  const c = data.case;
  const relief = c.requested_relief;
  const reliefLines = [relief?.primary, relief?.financial, relief?.penalty, ...(relief?.additional ?? [])].filter(Boolean) as string[];
  return (
    <ScreenShell title={c.title} subtitle={c.subtitle ?? undefined} onBack={goHome} wrapTitle maxWidth="max-w-2xl">
      <div className="space-y-4 pb-6" data-testid="case-page">
        {c.image_url && <img src={c.image_url} alt="" className="w-full max-h-64 object-cover rounded-3xl border border-white/15" />}

        <div className={PANEL}>
          {c.versus && <p className="text-xs font-bold text-white/55 mb-1">{c.versus}</p>}
          {c.description && <p className="text-white/90 leading-relaxed whitespace-pre-wrap">{c.description}</p>}
          {reliefLines.length > 0 && (
            <div className="mt-4">
              <h2 className={HEADING}>{t('casefile.relief')}</h2>
              <ul className="list-disc ps-5 space-y-0.5 text-sm text-white/80">{reliefLines.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </div>
          )}
        </div>

        <div>
          <button type="button" onClick={() => play()} className={`${gameButton('gold', 'md')} w-full !text-3xl !py-5 gap-3`}>
            <Play className="w-8 h-8" aria-hidden="true" /> {side ? t('casePage.playAs', { side: sideName(side).toUpperCase() }) : t('casePage.play')}
          </button>
          {side && (
            <button type="button" onClick={() => play(side === 'prosecution' ? 'defense' : 'prosecution')} className="block w-full mt-2 text-sm text-white/60 underline">
              {t('casePage.otherSide', { side: sideName(side === 'prosecution' ? 'defense' : 'prosecution') })}
            </button>
          )}
        </div>

        {data.witnesses.length > 0 && (
          <section>
            <h2 className={HEADING}>{t('casefile.witnesses')} ({data.witnesses.length})</h2>
            <div className="space-y-3">
              {data.witnesses.map(w => (
                <Accordion
                  key={w.id}
                  id={`w-${w.id}`}
                  header={
                    <div className="flex items-center gap-3">
                      {w.photo_url
                        ? <img src={w.photo_url} alt="" loading="lazy" className="w-12 h-12 rounded-xl object-cover border border-white/15 flex-none" />
                        : <div className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center flex-none"><User className="w-5 h-5 text-[#FFD43B]" aria-hidden="true" /></div>}
                      <div className="min-w-0">
                        <h3 className="font-bold text-white">{w.name}</h3>
                        <p className="text-xs text-white/60">{[w.role, w.occupation, w.age ? t('casePage.age', { count: w.age }) : null].filter(Boolean).join(' · ')}</p>
                      </div>
                    </div>
                  }
                >
                  {w.relationship && <p className="text-xs text-white/55 mb-2">{w.relationship}</p>}
                  {w.background && (
                    <div className="mb-3">
                      <h4 className={HEADING}>{t('casefile.background')}</h4>
                      <p className="text-sm text-white/80 leading-relaxed">{w.background}</p>
                    </div>
                  )}
                  {w.base_testimony && (
                    <div>
                      <h4 className={HEADING}>{t('casePage.statement')}</h4>
                      <p className="text-sm text-white/90 leading-relaxed whitespace-pre-wrap">{w.base_testimony}</p>
                    </div>
                  )}
                </Accordion>
              ))}
            </div>
          </section>
        )}

        {data.evidence.length > 0 && (
          <section>
            <h2 className={HEADING}>{t('casefile.evidence')} ({data.evidence.length})</h2>
            <div className="space-y-3">
              {data.evidence.map(e => {
                const urls = parseFileUrls(e.file_url);
                const images = urls.filter(isImageUrl);
                const files = urls.filter(u => !isImageUrl(u));
                return (
                  <Accordion
                    key={e.id}
                    id={`e-${e.id}`}
                    header={
                      <div>
                        <h3 className="flex items-center gap-1.5 font-bold text-white">
                          <FileText className="w-4 h-4 text-[#FFD43B] flex-none" aria-hidden="true" />
                          <span>{e.exhibit_label ? `${e.exhibit_label}: ` : ''}{e.title}</span>
                        </h3>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-white/50">{formatType(e.evidence_type)}</p>
                      </div>
                    }
                  >
                    {e.description && <p className="text-sm text-white/80 leading-relaxed">{e.description}</p>}
                    {e.content && (
                      <div className="mt-3 rounded-xl bg-white/5 border border-white/10 p-3">
                        <h4 className={HEADING}>{t('casefile.evidenceContent')}</h4>
                        <div className="text-sm text-white/90 whitespace-pre-wrap leading-relaxed">{e.content}</div>
                      </div>
                    )}
                    {images.map(url => (
                      <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block mt-3">
                        <img src={url} alt={e.title} loading="lazy" className="w-full max-h-[40vh] object-contain rounded-2xl border border-white/15 bg-black/30" />
                      </a>
                    ))}
                    {files.map((url, i) => (
                      <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 mt-3 text-sm font-bold text-[#FFD43B] underline">
                        <FileText className="w-4 h-4" aria-hidden="true" /> {files.length > 1 ? t('casefile.viewFileN', { n: i + 1 }) : t('casefile.viewFile')}
                      </a>
                    ))}
                  </Accordion>
                );
              })}
            </div>
          </section>
        )}

        <div>
          <button type="button" onClick={() => play()} className={`${gameButton('gold', 'md')} w-full !text-3xl !py-5 gap-3`}>
            <Play className="w-8 h-8" aria-hidden="true" /> {side ? t('casePage.playAs', { side: sideName(side).toUpperCase() }) : t('casePage.play')}
          </button>
          {side && (
            <button type="button" onClick={() => play(side === 'prosecution' ? 'defense' : 'prosecution')} className="block w-full mt-2 text-sm text-white/60 underline">
              {t('casePage.otherSide', { side: sideName(side === 'prosecution' ? 'defense' : 'prosecution') })}
            </button>
          )}
        </div>

        <ShareCaseButton caseId={c.id} title={c.title} variant="button" />
      </div>
    </ScreenShell>
  );
}
