import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { appConfirm } from '../lib/appDialog';
import { AlertTriangle, FileText, Loader2, RefreshCw, Save, Sparkles, Upload, X } from 'lucide-react';
import ScreenShell from './ScreenShell';
import { INPUT, gameButton } from './ui';
import OpposingPlaybook from './caseCreator/OpposingPlaybook';
import { Fields, ListEditor } from './caseCreator/JsonFields';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { DOC_BUCKET, docPath, validatePdf } from '../lib/caseDocument';
import { BLANKS, BLANK_EVIDENCE, BLANK_WITNESS } from '../lib/caseCreator/blank';
import { EMPTY_ANALYSIS, GenerateError, draftToCore, generateAnalysis, generateCore, toDraft } from '../lib/caseCreator/api';
import { buildPlaybook, } from '../lib/caseCreator/playbook';
import type { Side } from '../lib/caseCreator/playbook';
import { saveDraft } from '../lib/caseCreator/save';
import { customCaseSaveError } from '../lib/customCaseLimit';
import { validateDraft } from '../lib/caseCreator/validate';
import type { Draft, DraftEvidence, DraftWitness, GenerateOptions } from '../lib/caseCreator/types';

interface Props {
  onComplete: (caseId: string) => void;
  onCancel: () => void;
  /** Switch to the manual form instead */
  onManual: () => void;
}

type Tab = 'playbook' | 'case' | 'witnesses' | 'evidence' | 'analysis';
const TABS: { id: Tab; label: string }[] = [
  { id: 'playbook', label: 'Opposing playbook' },
  { id: 'case', label: 'Case' },
  { id: 'witnesses', label: 'Witnesses' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'analysis', label: 'Analysis' },
];

const field = INPUT;
const primary = gameButton('gold');
const MAX_NOTES = 40_000;

const nestedBlank = (path: string) => {
  if (path.endsWith('secret.knowledge')) return BLANKS.knowledge();
  if (path.endsWith('secret.witnesses')) return BLANKS['secret.witnesses']();
  return null;
};

const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function AiCaseBuilder({ onComplete, onCancel, onManual }: Props) {
  const { t, t: t_ } = useTranslation();
  const { user } = useAuth();
  const [side, setSide] = useState<Side | ''>('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [jurisdiction, setJurisdiction] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [docStoragePath, setDocStoragePath] = useState<string | null>(null);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<Tab>('playbook');
  const [busy, setBusy] = useState<null | 'upload' | 'core' | 'analysis' | 'save'>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [needsAnalysis, setNeedsAnalysis] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const options = (): GenerateOptions => ({
    jurisdiction, case_type: '', difficulty, duration: '', special: '', user_side: side || undefined,
  });
  const notesOk = notes.trim().length >= 80;
  const canGenerate = !!side && (!!file || !!docStoragePath || notesOk) && notes.length <= MAX_NOTES && busy === null;

  const check = useMemo(() => (draft ? validateDraft(draft, { practice: true }) : { errors: [], warnings: [] }), [draft]);
  const playbook = useMemo(() => (draft && side ? buildPlaybook(draft, side) : null), [draft, side]);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));

  const removeUpload = async (path: string | null) => {
    if (path) await supabase.storage.from(DOC_BUCKET).remove([path]).catch(() => undefined);
  };

  const pickFile = async (f: File | null) => {
    setFileError(null);
    if (!f) return;
    const problem = await validatePdf(f);
    if (problem) { setFileError(problem); return; }
    await removeUpload(docStoragePath);
    setDocStoragePath(null);
    setFile(f);
  };

  const clearFile = async () => {
    await removeUpload(docStoragePath);
    setDocStoragePath(null);
    setFile(null);
    setFileError(null);
  };

  const runAnalysis = async (base: Draft, path: string | null) => {
    setBusy('analysis');
    setError(null);
    try {
      const res = await generateAnalysis(base.source_story, options(), draftToCore(base), undefined, { document: path ? { path } : undefined });
      setWarnings((w) => [...w, ...res.warnings]);
      setDraft(toDraft(base.source_story, draftToCore(base), res.data));
      setNeedsAnalysis(false);
      if (path) setDocStoragePath(null); // the server deletes the file after this stage
    } catch (e) {
      setError(t('builder.analysisFailed', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const generate = async () => {
    if (!user || !side) return;
    setError(null);
    setWarnings([]);
    let path = docStoragePath;
    try {
      if (file && !path) {
        setBusy('upload');
        path = docPath(user.id, uid());
        const { error: upErr } = await supabase.storage.from(DOC_BUCKET).upload(path, file, { contentType: 'application/pdf' });
        if (upErr) throw new Error(t('builder.uploadFailed', { message: upErr.message }));
        setDocStoragePath(path);
      }
      setBusy('core');
      const story = notes.trim();
      const res = await generateCore(story, options(), undefined, { document: path ? { path } : undefined });
      setWarnings(res.warnings);
      const label = file ? `Uploaded file: ${file.name}` : '';
      const base = toDraft([story, label].filter(Boolean).join('\n\n') || label, res.data, EMPTY_ANALYSIS);
      setDraft(base);
      setNeedsAnalysis(true);
      setTab('playbook');
      await runAnalysis(base, path);
    } catch (e) {
      // A plan refusal (Pro only / monthly limit) is shown as it is, not as "generation failed".
      const planRefusal = e instanceof GenerateError && (e.code === 'pro_required' || e.code === 'limit_reached');
      setError(planRefusal ? (e as Error).message : t('builder.genFailed', { message: e instanceof Error ? e.message : String(e) }));
      setBusy(null);
    }
  };

  const save = async () => {
    if (!draft || check.errors.length) return;
    setBusy('save');
    setError(null);
    try {
      const res = await saveDraft(draft, { asCustom: true });
      onComplete(res.caseId);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const refusal = customCaseSaveError(message);
      setError(refusal === 'pro_required' ? t('builder.proOnly')
        : refusal === 'limit_reached' ? t('builder.limit')
        : message);
      setBusy(null);
    }
  };

  const discard = async () => {
    if (draft && !(await appConfirm({ title: t('builder.discardTitle'), message: t('builder.thrownAway'), confirmLabel: t('builder.discardBtn'), cancelLabel: t('builder.keepIt'), tone: 'danger' }))) return;
    await removeUpload(docStoragePath);
    setDraft(null);
    setDocStoragePath(null);
    setNeedsAnalysis(false);
    setError(null);
    setWarnings([]);
  };

  const back = async () => {
    if (draft && !(await appConfirm({ title: t('builder.discardLeave'), message: t('builder.thrownAway'), confirmLabel: t('builder.discardBtn'), cancelLabel: t('builder.stay'), tone: 'danger' }))) return;
    await removeUpload(docStoragePath);
    onCancel();
  };

  const working = busy === 'upload' || busy === 'core' || busy === 'analysis';

  return (
    <ScreenShell title={t('builder.title')} onBack={back} maxWidth="max-w-4xl">
      <div className="rounded-2xl bg-black/55 border border-white/15 backdrop-blur-sm p-5 space-y-5">
        {!draft && (
          <>
            <p className="text-sm text-white/70">
              {t('builder.intro')}
            </p>

            <div>
              <label className="block text-sm font-medium text-white/70 mb-2">{t('builder.whichSide')}</label>
              <div className="grid grid-cols-2 gap-3">
                {(['defence', 'prosecution'] as Side[]).map((s) => (
                  <button
                    key={s} type="button" onClick={() => setSide(s)} disabled={working} aria-pressed={side === s}
                    className={gameButton(side === s ? 'gold' : 'ghost', 'sm')}
                  >
                    {t(s === 'prosecution' ? 'builder.prosecution' : 'builder.defence')}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-white/70 mb-2">{t('builder.pdf')}</label>
              <input
                ref={fileInput} type="file" accept="application/pdf,.pdf" className="hidden"
                onChange={(e) => { void pickFile(e.target.files?.[0] ?? null); e.target.value = ''; }}
              />
              {file ? (
                <div className="flex items-center gap-3 rounded-lg border border-white/20 bg-black/40 px-3 py-2">
                  <FileText className="w-5 h-5 text-[#FFD43B] shrink-0" />
                  <span className="text-sm text-white truncate flex-1">{file.name}</span>
                  <span className="text-xs text-white/55">{(file.size / 1024 / 1024).toFixed(1)} MB</span>
                  <button onClick={() => void clearFile()} disabled={working} aria-label={t('builder.removePdf')} className="text-white/70 hover:text-white"><X className="w-4 h-4" /></button>
                </div>
              ) : (
                <button
                  type="button" onClick={() => fileInput.current?.click()} disabled={working}
                  className="w-full flex items-center justify-center gap-2 py-6 rounded-lg border-2 border-dashed border-white/25 text-white/70 hover:border-[#FFD43B] hover:text-white transition-colors"
                >
                  <Upload className="w-5 h-5" /> {t('builder.choosePdf')}
                </button>
              )}
              {fileError && <p role="alert" className="text-sm text-red-300 mt-2">{fileError}</p>}
              <p className="text-xs text-white/55 mt-2">
                {t('builder.privacy')}
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-white/70 mb-2">{file ? t('builder.extraNotes') : t('builder.pasteNotes')}</label>
              <textarea
                value={notes} onChange={(e) => setNotes(e.target.value)} rows={file ? 4 : 9} maxLength={MAX_NOTES}
                placeholder={file ? t('builder.phFile') : t('builder.phPaste')}
                className={field}
              />
              {!file && notes.trim().length > 0 && !notesOk && <p className="text-xs text-amber-300 mt-1">{t('builder.moreDetail')}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} placeholder={t('builder.jurisdiction')} className={field} />
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className={field}>
                <option value="">{t('builder.diffAuto')}</option>
                <option value="easy">{t('builder.easy')}</option>
                <option value="medium">{t('builder.medium')}</option>
                <option value="hard">{t('builder.hard')}</option>
              </select>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button onClick={generate} disabled={!canGenerate} className={`${primary} flex-1`}>
                {working ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
                {busy === 'upload' ? t('builder.uploading') : busy === 'core' ? t('builder.step1') : busy === 'analysis' ? t('builder.step2') : t('builder.build')}
              </button>
              <button onClick={onManual} disabled={working} className="px-5 py-3 text-white/70 hover:text-white">{t('builder.manual')}</button>
            </div>
            {working && <p className="text-xs text-white/55">{t('builder.takes')}</p>}
            {!side && <p className="text-xs text-white/55">{t('builder.pickSide')}</p>}
          </>
        )}

        {error && (
          <div role="alert" className="flex gap-2 rounded-lg border border-red-400/40 bg-red-950/40 p-3 text-sm text-red-200">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> <span>{error}</span>
          </div>
        )}

        {draft && (
          <div className="space-y-4">
            {needsAnalysis && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-100">
                <span>{busy === 'analysis' ? t('builder.building') : t('builder.notReady')}</span>
                <button onClick={() => void runAnalysis(draft, docStoragePath)} disabled={busy !== null} className="flex items-center gap-1 px-3 py-1.5 bg-[#FFD43B] text-black font-semibold rounded disabled:opacity-50 shrink-0">
                  {busy === 'analysis' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} {t('builder.retry')}
                </button>
              </div>
            )}

            {(check.errors.length > 0 || check.warnings.length > 0 || warnings.length > 0) && (
              <details className="rounded-lg border border-white/15 bg-black/30" open={check.errors.length > 0}>
                <summary className="px-4 py-2 text-sm cursor-pointer text-white/80">
                  <span className="text-red-300">{t('builder.problems', { n: check.errors.length })}</span> · <span className="text-amber-300">{t('builder.notes', { n: check.warnings.length + warnings.length })}</span>
                </summary>
                <ul className="px-4 pb-3 text-xs space-y-1">
                  {check.errors.map((m, i) => <li key={`e${i}`} className="text-red-300">• {m}</li>)}
                  {check.warnings.map((m, i) => <li key={`w${i}`} className="text-amber-300">• {m}</li>)}
                  {warnings.map((m, i) => <li key={`s${i}`} className="text-white/55">• {t('builder.note')} {m}</li>)}
                </ul>
              </details>
            )}

            <div className="flex flex-wrap gap-1 border-b border-white/15">
              {TABS.map((t) => (
                <button
                  key={t.id} onClick={() => setTab(t.id)}
                  className={`px-3 py-2 text-sm rounded-t ${tab === t.id ? 'bg-white/10 text-white border border-b-0 border-white/20' : 'text-white/55 hover:text-white'}`}
                >
                  {t_(({ playbook: 'builder.tabPlaybook', case: 'builder.tabCase', witnesses: 'builder.witnesses', evidence: 'builder.evidence', analysis: 'builder.analysis' } as const)[t.id])}
                  {t.id === 'witnesses' && <span className="ms-1 text-xs text-white/45">{draft.witnesses.length}</span>}
                  {t.id === 'evidence' && <span className="ms-1 text-xs text-white/45">{draft.evidence.length}</span>}
                </button>
              ))}
            </div>

            <div className="rounded-lg border border-white/15 bg-black/30 p-4 space-y-5">
              {tab === 'playbook' && playbook && <OpposingPlaybook playbook={playbook} />}
              {tab === 'case' && (
                <>
                  <Fields value={draft.case} onChange={(v) => set('case', v)} path="case" />
                  <details className="rounded-lg border border-white/15 p-3">
                    <summary className="cursor-pointer text-[#FFD43B] text-sm font-semibold">{t('builder.truth')}</summary>
                    <div className="mt-3 space-y-4">
                      <Fields value={draft.truth} onChange={(v) => set('truth', v)} path="truth" />
                      <Fields value={draft.theories} onChange={(v) => set('theories', v)} path="theories" />
                    </div>
                  </details>
                  <ListEditor label={t('builder.facts')} items={draft.facts} onChange={(v) => set('facts', v)} blank={() => ({ ...BLANKS.facts(), id: `F${draft.facts.length + 1}` })} />
                  <ListEditor label={t('builder.timeline')} items={draft.timeline} onChange={(v) => set('timeline', v)} blank={BLANKS.timeline} />
                </>
              )}
              {tab === 'witnesses' && (
                <ListEditor
                  label={t('builder.witnesses')} items={draft.witnesses} onChange={(v) => set('witnesses', v)}
                  blank={() => BLANK_WITNESS(draft.witnesses.length + 1)} rootBlank={nestedBlank} path="witnesses"
                  title={(w: DraftWitness) => `${w.code} · ${w.name || t('builder.unnamed')}${w.role ? ` — ${w.role}` : ''}`}
                />
              )}
              {tab === 'evidence' && (
                <ListEditor
                  label={t('builder.evidence')} items={draft.evidence} onChange={(v) => set('evidence', v)}
                  blank={() => BLANK_EVIDENCE(draft.evidence.length + 1)} rootBlank={nestedBlank} path="evidence"
                  title={(e: DraftEvidence) => `${e.code} · ${e.title || t('builder.untitled')}${e.is_hidden ? ` ${t('builder.hidden')}` : ''}`}
                />
              )}
              {tab === 'analysis' && (
                <>
                  <ListEditor label={t('builder.loopholes')} items={draft.loopholes} onChange={(v) => set('loopholes', v)} blank={BLANKS.loopholes} />
                  <ListEditor label={t('builder.contradictions')} items={draft.contradictions} onChange={(v) => set('contradictions', v)} blank={BLANKS.contradictions} />
                  <ListEditor label={t('builder.redHerrings')} items={draft.red_herrings} onChange={(v) => set('red_herrings', v)} blank={BLANKS.red_herrings} />
                  <ListEditor label={t('builder.legalIssues')} items={draft.legal_issues} onChange={(v) => set('legal_issues', v)} blank={BLANKS.legal_issues} />
                  <ListEditor label={t('builder.objections')} items={draft.objections} onChange={(v) => set('objections', v)} blank={BLANKS.objections} />
                  <ListEditor label={t('builder.verdictIssues')} items={draft.verdict_issues} onChange={(v) => set('verdict_issues', v)} blank={BLANKS.verdict_issues} />
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button onClick={save} disabled={busy !== null || check.errors.length > 0 || needsAnalysis} className={primary}>
                {busy === 'save' ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />} {t('builder.saveBegin')}
              </button>
              <button onClick={() => void discard()} disabled={busy !== null} className="px-4 py-3 text-white/70 hover:text-white">{t('builder.discard')}</button>
              <span className="text-xs text-white/55">{t('builder.savedPrivate')}</span>
            </div>
          </div>
        )}
      </div>
    </ScreenShell>
  );
}
