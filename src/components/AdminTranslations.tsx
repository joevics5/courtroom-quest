import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Languages, Loader2, Check, Trash2, RefreshCw, Square } from 'lucide-react';
import { appAlert, appConfirm } from '../lib/appDialog';
import { LANGUAGES } from '../i18n/languages';
import {
  deleteCaseTranslation, fetchTranslationStatus, setTranslationReviewed, translateAndSaveCase, translationState,
  type TranslationState, type TranslationStatusRow
} from '../lib/caseTranslationAdmin';

const CHIP: Record<TranslationState, { label: string; cls: string }> = {
  missing: { label: 'Missing', cls: 'bg-slate-700 text-slate-300' },
  stale: { label: 'Out of date', cls: 'bg-amber-900/60 text-amber-300' },
  ready: { label: 'Ready (not reviewed)', cls: 'bg-blue-900/60 text-blue-300' },
  reviewed: { label: 'Reviewed', cls: 'bg-emerald-900/60 text-emerald-300' }
};

const PAUSE_MS = 2500; // stays under the AI's per-minute limit

/** Admin: translate the text players read in each case, check how far each language has got, mark it reviewed. */
export default function AdminTranslations({ onBack }: { onBack: () => void }) {
  const languages = LANGUAGES.filter(l => l.code !== 'en');
  const [lang, setLang] = useState(languages[0]?.code ?? 'es');
  const [rows, setRows] = useState<TranslationStatusRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number; failed: number } | null>(null);
  const stopRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await fetchTranslationStatus(lang)); }
    catch (e) { console.error(e); await appAlert('Could not load the translation status. Are you signed in as an admin?'); }
    finally { setLoading(false); }
  }, [lang]);
  useEffect(() => { void load(); }, [load]);

  const mark = (id: string, on: boolean) => setBusy(prev => { const n = new Set(prev); if (on) n.add(id); else n.delete(id); return n; });

  const translateOne = async (row: TranslationStatusRow, quiet = false): Promise<boolean> => {
    mark(row.case_id, true);
    try { await translateAndSaveCase(row.case_id, lang); return true; }
    catch (e) {
      console.error('Translation failed:', e);
      if (!quiet) await appAlert(`Could not translate "${row.title}": ${e instanceof Error ? e.message : 'unknown error'}`);
      return false;
    } finally { mark(row.case_id, false); }
  };

  const translateTodo = async () => {
    const todo = rows.filter(r => translationState(r) === 'missing' || translationState(r) === 'stale');
    if (!todo.length) return;
    if (!(await appConfirm(`Translate ${todo.length} case(s) into ${LANGUAGES.find(l => l.code === lang)?.englishName}? This uses the AI once or more per case.`))) return;
    stopRef.current = false;
    let failed = 0;
    setBulk({ done: 0, total: todo.length, failed: 0 });
    for (let i = 0; i < todo.length && !stopRef.current; i++) {
      if (!(await translateOne(todo[i], true))) failed++;
      setBulk({ done: i + 1, total: todo.length, failed });
      await load();
      if (i < todo.length - 1) await new Promise(r => setTimeout(r, PAUSE_MS));
    }
    setBulk(null);
    if (failed) await appAlert(`${failed} case(s) could not be translated. Try them again one by one.`);
  };

  const counts = rows.reduce((acc, r) => { acc[translationState(r)]++; return acc; }, { missing: 0, stale: 0, ready: 0, reviewed: 0 } as Record<TranslationState, number>);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-6">
      <div className="max-w-5xl mx-auto">
        <button onClick={onBack} className="flex items-center gap-2 text-slate-400 hover:text-white mb-6 transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back to Admin
        </button>
        <div className="flex items-center gap-4 mb-6">
          <div className="flex items-center justify-center w-12 h-12 bg-amber-600 rounded-full"><Languages className="w-6 h-6 text-white" /></div>
          <div>
            <h1 className="text-3xl font-bold text-white">Case translations</h1>
            <p className="text-slate-400 text-sm">Only the text players read is translated (title, description, witness statements, evidence). Names and everything the AI alone reads stay English.</p>
          </div>
        </div>

        <div className="bg-slate-800 rounded-lg border border-slate-700 p-4 mb-4 flex flex-wrap items-center gap-3">
          <label className="text-slate-300 text-sm">Language</label>
          <select value={lang} onChange={e => setLang(e.target.value)} disabled={!!bulk}
            className="bg-slate-700 border border-slate-600 text-white rounded-lg px-3 py-2 text-sm">
            {languages.map(l => <option key={l.code} value={l.code}>{l.nativeName} ({l.englishName})</option>)}
          </select>
          <div className="text-xs text-slate-400 flex gap-3 flex-wrap">
            <span>{counts.reviewed} reviewed</span><span>{counts.ready} ready</span><span>{counts.stale} out of date</span><span>{counts.missing} missing</span>
          </div>
          <div className="ms-auto flex gap-2">
            {bulk ? (
              <button onClick={() => { stopRef.current = true; }} className="flex items-center gap-2 px-4 py-2 bg-red-700 hover:bg-red-800 text-white rounded-lg text-sm">
                <Square className="w-4 h-4" /> Stop ({bulk.done}/{bulk.total}{bulk.failed ? `, ${bulk.failed} failed` : ''})
              </button>
            ) : (
              <button onClick={translateTodo} disabled={counts.missing + counts.stale === 0}
                className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white rounded-lg text-sm">
                <Languages className="w-4 h-4" /> Translate all missing and out of date ({counts.missing + counts.stale})
              </button>
            )}
          </div>
        </div>

        <div className="bg-slate-800 rounded-lg border border-slate-700 divide-y divide-slate-700">
          {loading && rows.length === 0 && <p className="p-6 text-slate-400">Loading…</p>}
          {rows.map(r => {
            const state = translationState(r);
            const working = busy.has(r.case_id);
            return (
              <div key={r.case_id} className="p-3 sm:p-4 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[12rem]">
                  <div className="text-white text-sm font-medium">{r.title}</div>
                  <div className="text-xs text-slate-400 capitalize">{r.difficulty}</div>
                </div>
                <span className={`text-xs px-2 py-1 rounded ${CHIP[state].cls}`}>{CHIP[state].label}</span>
                <button onClick={async () => { await translateOne(r); await load(); }} disabled={working || !!bulk}
                  className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded text-xs">
                  {working ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  {state === 'missing' ? 'Translate' : 'Redo'}
                </button>
                {r.has_translation && (
                  <>
                    <button onClick={async () => { await setTranslationReviewed(r.case_id, lang, !r.reviewed); await load(); }}
                      className="flex items-center gap-1 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded text-xs">
                      <Check className="w-3 h-3" /> {r.reviewed ? 'Unmark reviewed' : 'Mark reviewed'}
                    </button>
                    <button onClick={async () => { if (await appConfirm(`Delete the ${lang} translation of "${r.title}"?`)) { await deleteCaseTranslation(r.case_id, lang); await load(); } }}
                      className="p-1.5 text-slate-400 hover:text-red-400" aria-label="Delete translation"><Trash2 className="w-4 h-4" /></button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
