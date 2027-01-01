import { newlineOnTab, placeholderForDevice, sendsOnEnter, tabsToNewlines } from '../lib/textareaKeys';
import { Trans, useTranslation } from 'react-i18next';
import { useState, useEffect, useRef } from 'react';
import GameTip from './GameTip';
import { appAlert } from '../lib/appDialog';
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, FileText, Info, Mic, Send, User, Users, X } from 'lucide-react';
import { db } from '../lib/database';
import EvidenceViewer from './EvidenceViewer';
import HeroBackground from './HeroBackground';
import InitialsAvatar from './InitialsAvatar';
import { getEvidenceIcon, formatEvidenceType } from '../lib/evidenceDisplay';
import { generateWitnessResponse as generateAIWitnessResponse } from '../lib/ai/trialAI';
import { useSpeechRecognition } from '../lib/useSpeechRecognition';
import { speakAs } from '../lib/speech';
import { MAX_WITNESS_HISTORY } from '../lib/witnessHistory';
import type { Evidence, Witness, WitnessInteraction, CaseSession, Case } from '../types';

interface InvestigationProps {
  session: CaseSession | null;
  onProceedToTrial: () => void;
  onBack: () => void;
  /** Two players: whether each of us has pressed Proceed. Absent against the computer or on one phone. */
  liveReady?: { iAmReady: boolean; opponentReady: boolean; opponentName: string };
  /** Two players: tells the other player what I am looking at ("is interviewing Sam"). */
  onStatus?: (text: string) => void;
  showCaseReview?: boolean;
  caseForReview?: Case | null;
  onReviewAccept?: () => void;
  onReviewReject?: () => void;
  /** A short tip for newer players on normal (non Quick Start) games. */
  showTip?: boolean;
}

export default function Investigation({ session, onProceedToTrial, onBack, liveReady, onStatus, showCaseReview = false, caseForReview, onReviewAccept, onReviewReject, showTip = false }: InvestigationProps) {
  const { t } = useTranslation();
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [witnesses, setWitnesses] = useState<Witness[]>([]);
  const [selectedTab, setSelectedTab] = useState<'overview' | 'evidence' | 'witnesses'>('overview');
  const [caseDetails, setCaseDetails] = useState<any>(null);
  const [selectedWitness, setSelectedWitness] = useState<Witness | null>(null);
  const [selectedEvidence, setSelectedEvidence] = useState<Evidence | null>(null);
  const [question, setQuestion] = useState('');
  const { isListening, isSupported: speechSupported, start: startListening, stop: stopListening } = useSpeechRecognition({
    onResult: (transcript) => {
      setQuestion(prev => prev ? `${prev} ${transcript}` : transcript);
    },
    onError: (message) => {
      console.warn('[Investigation] Speech recognition:', message);
    }
  });
  const [interactions, setInteractions] = useState<WitnessInteraction[]>([]);
  const [isQuestioningLoading, setIsQuestioningLoading] = useState(false);
  const [showPitchModal, setShowPitchModal] = useState(false);
  const [showAcceptModal, setShowAcceptModal] = useState(false);
  // Open by default: most players would never think to open it. It closes with the button at the top or the one below it.
  const [showWitnessInfo, setShowWitnessInfo] = useState(true);

  // The other player sees what I am looking at as I move around the case file.
  useEffect(() => {
    if (!onStatus) return;
    onStatus(
      selectedWitness ? `is interviewing ${selectedWitness.name.split(' ')[0]}`
        : selectedEvidence ? `is examining ${selectedEvidence.title}`
        : selectedTab === 'evidence' ? 'is going through the evidence'
        : selectedTab === 'witnesses' ? 'is looking over the witnesses'
        : 'is reading the case file'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTab, selectedWitness?.id, selectedEvidence?.id]);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (session) {
      loadData();
    }
  }, [session]);

  useEffect(() => {
    if (showCaseReview && caseForReview) {
      setShowPitchModal(true);
    }
  }, [showCaseReview, caseForReview]);

  // Each witness opens with their info showing
  useEffect(() => {
    setShowWitnessInfo(true);
  }, [selectedWitness?.id]);

  // Auto-scroll to bottom when new interactions are added or loading state changes
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [interactions, isQuestioningLoading, selectedWitness]);

  const loadData = async () => {
    try {
      const [evidenceData, witnessData, interactionData, caseData] = await Promise.all([
        db.evidence.getCaseEvidence(session.case_id),
        db.witnesses.getCaseWitnesses(session.case_id),
        db.interactions.getSessionInteractions(session.id),
        db.cases.getCaseWithDetails(session.case_id)
      ]);

      setEvidence(evidenceData);
      setWitnesses(witnessData);
      setInteractions(interactionData);
      setCaseDetails(caseData);
    } catch (error) {
      console.error('Failed to load investigation data:', error);
    }
  };

  const handleAskQuestion = async () => {
    if (!selectedWitness || !question.trim()) return;

    console.log('handleAskQuestion called');
    console.log('Witness:', selectedWitness.name);
    console.log('Question:', question);
    
    setIsQuestioningLoading(true);
    try {
      // Get previous interactions with this witness for context
      // The last few questions and answers, so the witness stays consistent with what they said.
      const previousInteractions = getWitnessInteractions(selectedWitness.id)
        .map(i => ({ question: i.question, response: i.response }))
        .slice(-MAX_WITNESS_HISTORY);

      console.log('Previous interactions:', previousInteractions.length);
      
      // Generate AI-powered response using Gemini
      console.log('Calling generateAIWitnessResponse...');
      const response = await generateAIWitnessResponse(
        selectedWitness,
        question.trim(),
        previousInteractions,
        'interview'
      );
      
      console.log('Received response:', response.substring(0, 100) + '...');
      speakAs('witness', response);

      const interaction = await db.interactions.addInteraction({
        session_id: session.id,
        witness_id: selectedWitness.id,
        question: question.trim(),
        response,
        phase: 'pre_trial',
        interaction_order: interactions.length + 1
      });

      setInteractions([...interactions, interaction]);
      setQuestion('');
    } catch (error) {
      console.error('Failed to record interaction:', error);
      const message = error instanceof Error ? error.message : String(error);
      void appAlert({ title: t('invest.askFailTitle'), message: t('invest.askFail', { message }), tone: 'error' });
    } finally {
      setIsQuestioningLoading(false);
    }
  };


  const getWitnessInteractions = (witnessId: string) => {
    return interactions.filter(i => i.witness_id === witnessId);
  };

  const handleAcceptCase = () => {
    setShowPitchModal(false);
    setShowAcceptModal(true);
  };

  const handleBeginInvestigation = () => {
    setShowAcceptModal(false);
    if (onReviewAccept) {
      onReviewAccept();
    }
  };

  const defendantName =
    caseForReview?.defendant_name ||
    (caseForReview?.truth_state as any)?.defendant_name ||
    caseDetails?.defendant_name ||
    (caseDetails?.truth_state as any)?.defendant_name ||
    '';

  const reviewModals = (
    <>
      {showPitchModal && caseForReview && (
        <CaseBriefModal
          caseForReview={caseForReview}
          defendantName={defendantName || t('invest.defendantFallback')}
          onReject={() => {
            setShowPitchModal(false);
            onReviewReject?.();
          }}
          onAccept={handleAcceptCase}
        />
      )}
      {showAcceptModal && caseForReview && (
        <AcceptedModal defendantName={defendantName || 'the defendant'} onBegin={handleBeginInvestigation} />
      )}
    </>
  );

  if (selectedEvidence) {
    return (
      <EvidenceViewer
        evidence={selectedEvidence}
        onBack={() => setSelectedEvidence(null)}
      />
    );
  }

  // Reviewing a case before a game exists: just the brief, over the game background
  if (!session && showCaseReview) {
    return (
      <div className="relative min-h-[100dvh] bg-[#0b0d14]">
        <HeroBackground overlay="from-black/85 via-black/80 to-black/90" />
        {reviewModals}
      </div>
    );
  }

  if (!session) {
    return null;
  }

  const totalQuestions = interactions.length;
  const safeTop = { paddingTop: 'max(env(safe-area-inset-top), 12px)' };
  const safeBottom = { paddingBottom: 'max(env(safe-area-inset-bottom), 16px)' };

  /* ───────────── Witness interview: a chat, full screen ───────────── */
  if (selectedWitness) {
    const history = getWitnessInteractions(selectedWitness.id);
    return (
      <div className="relative h-[100dvh] overflow-hidden bg-[#0b0d14]">
        <HeroBackground overlay="from-black/85 via-black/80 to-black/90" />
        <div className="relative z-10 h-full flex flex-col max-w-2xl lg:max-w-3xl mx-auto">
          <div className="flex-none px-4 pb-3 border-b border-white/10 bg-black/40 backdrop-blur-sm" style={safeTop}>
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelectedWitness(null)}
                aria-label={t('invest.backWitnesses')}
                className="flex-none flex items-center justify-center w-11 h-11 rounded-full bg-black/55 border border-white/15 text-white"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <InitialsAvatar name={selectedWitness.name} size="md" />
              <div className="flex-1 min-w-0">
                <h2 className="font-game text-3xl text-white leading-none truncate">{selectedWitness.name}</h2>
                <p className="text-sm text-white/60 capitalize truncate">{selectedWitness.role}</p>
              </div>
              <button
                onClick={() => setShowWitnessInfo(!showWitnessInfo)}
                aria-expanded={showWitnessInfo}
                aria-label={showWitnessInfo ? t('invest.hideInfo') : t('invest.showInfo')}
                className="flex-none flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 h-9 text-xs font-bold text-white"
              >
                {showWitnessInfo ? t('invest.hideInfoBtn') : t('invest.infoBtn')}
                {showWitnessInfo ? <X className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>

            {showWitnessInfo && (
              <div className="mt-3 space-y-2 max-h-[40dvh] overflow-y-auto">
                <div className="rounded-2xl bg-white/5 border border-white/15 p-3">
                  <h3 className="text-[11px] font-black tracking-widest text-[#FFD43B] mb-1">{t('invest.background')}</h3>
                  <p className="text-sm text-white/80 leading-relaxed">{selectedWitness.background}</p>
                </div>
                <div className="rounded-2xl bg-[#FFD43B]/10 border border-[#F2B705]/40 p-3">
                  <h3 className="text-[11px] font-black tracking-widest text-[#FFD43B] mb-1">{t('invest.testimony')}</h3>
                  <p className="text-sm text-white/85 whitespace-pre-wrap leading-relaxed">{selectedWitness.base_testimony}</p>
                </div>
                <button
                  onClick={() => setShowWitnessInfo(false)}
                  aria-label={t('invest.closeInfo')}
                  className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-white/10 border border-white/15 py-2 text-xs font-bold text-white/80"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                  {t('invest.closeStart')}
                </button>
              </div>
            )}
          </div>

          <div ref={chatContainerRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4">
            {history.length === 0 && !isQuestioningLoading && (
              <div className="text-center py-10">
                <Users className="w-10 h-10 mx-auto text-white/25 mb-3" />
                <p className="font-game text-2xl text-white/80">{t('invest.noQuestions')}</p>
                <p className="text-sm text-white/50 mt-1">{t('invest.askHint', { name: selectedWitness.name.split(' ')[0] })}</p>
              </div>
            )}

            {history.map(interaction => (
              <div key={interaction.id} className="space-y-2">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-ee-md bg-[#FFD43B]/15 border border-[#FFD43B]/40 px-4 py-2.5">
                    <div className="text-[10px] font-black tracking-widest text-[#FFD43B] mb-0.5">{t('invest.you')}</div>
                    <p className="text-white leading-snug">{interaction.question}</p>
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-2xl rounded-es-md bg-white/10 border border-white/15 px-4 py-2.5">
                    <div className="text-[10px] font-black tracking-widest text-white/50 mb-0.5">{selectedWitness.name.toUpperCase()}</div>
                    <p className="text-white/90 leading-snug">{interaction.response}</p>
                  </div>
                </div>
              </div>
            ))}

            {isQuestioningLoading && (
              <div className="space-y-2">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-ee-md bg-[#FFD43B]/15 border border-[#FFD43B]/40 px-4 py-2.5">
                    <div className="text-[10px] font-black tracking-widest text-[#FFD43B] mb-0.5">{t('invest.you')}</div>
                    <p className="text-white leading-snug">{question}</p>
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="rounded-2xl rounded-es-md bg-white/10 border border-white/15 px-4 py-3 flex items-center gap-1.5" aria-label={t('invest.thinking', { name: selectedWitness.name })}>
                    <span className="animate-pulse text-white/60">●</span>
                    <span className="animate-pulse text-white/60" style={{ animationDelay: '0.2s' }}>●</span>
                    <span className="animate-pulse text-white/60" style={{ animationDelay: '0.4s' }}>●</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex-none px-4 pt-3 border-t border-white/10 bg-black/50 backdrop-blur-sm" style={safeBottom}>
            <div className="flex items-end gap-2">
              <div className="relative flex-1">
                <textarea
                  value={question}
                  onChange={(e) => tabsToNewlines(e, setQuestion)}
                  onKeyDown={(e) => {
                    if (newlineOnTab(e, question, setQuestion) !== null) return;
                    if (sendsOnEnter(e)) {
                      e.preventDefault();
                      handleAskQuestion();
                    }
                  }}
                  placeholder={placeholderForDevice(t('invest.placeholder', { name: selectedWitness.name.split(' ')[0] }))}
                  disabled={isQuestioningLoading}
                  rows={2}
                  className="w-full px-4 py-3 pe-12 bg-black/50 border border-white/20 rounded-2xl text-white placeholder-white/35 focus:outline-none focus:border-[#FFD43B] resize-none"
                />
                {speechSupported && (
                  <button
                    type="button"
                    onClick={() => (isListening ? stopListening() : startListening())}
                    disabled={isQuestioningLoading}
                    title={isListening ? t('invest.stopRec') : t('invest.speak')}
                    className={`absolute end-2 top-2 w-9 h-9 flex items-center justify-center rounded-full transition-colors disabled:opacity-40 ${
                      isListening ? 'bg-red-600 animate-pulse' : 'bg-white/15 hover:bg-white/25'
                    }`}
                  >
                    <Mic className="w-4 h-4 text-white" />
                  </button>
                )}
              </div>
              <button
                onClick={handleAskQuestion}
                disabled={!question.trim() || isQuestioningLoading}
                aria-label={t('invest.send')}
                className="flex-none flex items-center justify-center w-14 h-14 rounded-2xl bg-[#FFD43B] text-black border-b-4 border-[#B8860B] active:translate-y-0.5 active:border-b-2 transition-all disabled:opacity-40 disabled:grayscale"
              >
                <Send className="w-6 h-6" />
              </button>
            </div>
          </div>
        </div>
        {reviewModals}
      </div>
    );
  }

  /* ───────────── Main investigation screen ───────────── */
  const tabs: Array<{ key: 'overview' | 'evidence' | 'witnesses'; label: string; icon: typeof Info; count?: number }> = [
    { key: 'overview', label: t('invest.tabBrief'), icon: Info },
    { key: 'evidence', label: t('invest.tabEvidence'), icon: FileText, count: evidence.length },
    { key: 'witnesses', label: t('invest.tabWitnesses'), icon: Users, count: witnesses.length }
  ];

  const caseTypeLabel = caseDetails?.case_type ? String(caseDetails.case_type).replace(/_/g, ' ') : '';
  const shownDefendant = caseDetails?.defendant_name || (caseDetails?.truth_state as any)?.defendant_name;
  const interviewedCount = new Set(interactions.map(i => i.witness_id)).size;

  return (
    <div className="relative h-[100dvh] overflow-hidden bg-[#0b0d14]">
      <HeroBackground overlay="from-black/85 via-black/80 to-black/90" />

      <div className="relative z-10 h-full flex flex-col max-w-2xl lg:max-w-5xl mx-auto">
        <div className="flex-none px-4" style={safeTop}>
          <header className="flex items-center gap-3">
            <button
              onClick={onBack}
              aria-label={t('common.back')}
              className="flex-none flex items-center justify-center w-11 h-11 rounded-full bg-black/55 border border-white/15 text-white"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="logo-gold font-game text-4xl leading-none">{t('invest.title')}</h1>
              <p className="text-white/60 text-xs mt-1 truncate">{caseDetails?.title || t('invest.sub')}</p>
            </div>
          </header>

          {session?.session_state?.quickStart && (
            <GameTip>
              <Trans i18nKey="invest.tipQuick" components={{ b: <strong /> }} />
            </GameTip>
          )}

          {showTip && !session?.session_state?.quickStart && (
            <GameTip>
              <Trans i18nKey="invest.tip" components={{ b: <strong /> }} />
            </GameTip>
          )}

          <nav className="mt-3 grid grid-cols-3 gap-2" aria-label={t('invest.sections')}>
            {tabs.map(tab => {
              const Icon = tab.icon;
              const active = selectedTab === tab.key;
              return (
                <button
                  key={tab.key}
                  onClick={() => setSelectedTab(tab.key)}
                  aria-pressed={active}
                  className={`flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-sm font-black tracking-wide transition-all border-b-4 active:translate-y-0.5 active:border-b-2 ${
                    active ? 'bg-[#FFD43B] text-black border-[#B8860B]' : 'bg-black/60 text-white/80 border-white/20 border-x border-t border-x-white/10 border-t-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                  {tab.count !== undefined && (
                    <span className={`rounded-full px-1.5 min-w-[20px] text-[11px] leading-5 ${active ? 'bg-black/15' : 'bg-white/15'}`}>{tab.count}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-3 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-4 lg:content-start">
          {selectedTab === 'overview' && (
            caseDetails ? (
              <>
                <div className="flex flex-wrap gap-2 lg:col-span-2">
                  {caseTypeLabel && (
                    <span className="rounded-full bg-sky-500/20 border border-sky-400/50 px-3 py-1 text-xs font-black tracking-wide text-sky-200 uppercase">{caseTypeLabel}</span>
                  )}
                  {shownDefendant && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-bold text-white/85">
                      <User className="w-3.5 h-3.5" /> {t('extra.defendant', { name: shownDefendant })}
                    </span>
                  )}
                </div>

                <div className="rounded-3xl bg-black/65 border border-white/15 backdrop-blur-sm p-5">
                  <h2 className="font-game text-4xl text-white leading-none">{caseDetails.title}</h2>
                  <p className="mt-3 text-[15px] text-white/80 leading-relaxed whitespace-pre-line">{caseDetails.description}</p>
                </div>

                {caseDetails.case_summary && (
                  <div className="rounded-3xl bg-black/65 border border-white/15 backdrop-blur-sm p-5">
                    <h3 className="text-[11px] font-black tracking-widest text-[#FFD43B] mb-2">{t('invest.summary')}</h3>
                    <p className="text-[15px] text-white/80 leading-relaxed whitespace-pre-line">{caseDetails.case_summary}</p>
                  </div>
                )}

                <div className="rounded-3xl bg-black/65 border border-white/15 backdrop-blur-sm p-4">
                  <h3 className="font-game text-2xl text-white/90 leading-none mb-3">{t('invest.plan')}</h3>
                  <ol className="space-y-2">
                    <li>
                      <button onClick={() => setSelectedTab('evidence')} className="w-full flex items-center gap-3 rounded-2xl bg-white/5 border border-white/10 p-3 text-start">
                        <span className="flex-none flex items-center justify-center w-8 h-8 rounded-full bg-[#FFD43B] text-black font-black text-sm">1</span>
                        <span className="flex-1 text-white font-semibold">{t('invest.plan1')}</span>
                        <ChevronRight className="w-5 h-5 text-[#FFD43B]" />
                      </button>
                    </li>
                    <li>
                      <button onClick={() => setSelectedTab('witnesses')} className="w-full flex items-center gap-3 rounded-2xl bg-white/5 border border-white/10 p-3 text-start">
                        <span className="flex-none flex items-center justify-center w-8 h-8 rounded-full bg-[#FFD43B] text-black font-black text-sm">2</span>
                        <span className="flex-1 text-white font-semibold">{t('invest.plan2')}</span>
                        <ChevronRight className="w-5 h-5 text-[#FFD43B]" />
                      </button>
                    </li>
                    <li className="flex items-center gap-3 rounded-2xl bg-white/5 border border-white/10 p-3">
                      <span className="flex-none flex items-center justify-center w-8 h-8 rounded-full bg-[#FFD43B] text-black font-black text-sm">3</span>
                      <span className="flex-1 text-white font-semibold">{t('invest.plan3')}</span>
                    </li>
                  </ol>
                </div>
              </>
            ) : (
              <p className="text-center text-white/50 py-10 lg:col-span-2">{t('invest.loading')}</p>
            )
          )}

          {selectedTab === 'evidence' && (
            evidence.length === 0 ? (
              <p className="text-center text-white/50 py-10 lg:col-span-2">{t('invest.noEvidence')}</p>
            ) : (
              evidence.map(item => {
                const Icon = getEvidenceIcon(item.evidence_type);
                return (
                  <button
                    key={item.id}
                    onClick={() => setSelectedEvidence(item)}
                    className="w-full flex items-center gap-3 rounded-2xl bg-black/65 border border-white/15 backdrop-blur-sm p-3 text-start border-b-4 border-b-white/25 active:translate-y-0.5 active:border-b-2 transition-all"
                  >
                    <span className="flex-none flex items-center justify-center w-14 h-14 rounded-xl bg-amber-500 text-black font-game text-3xl">
                      {(item.exhibit_label || 'E').replace(/exhibit\s*/i, '').slice(0, 2)}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold text-white leading-tight">{item.title}</span>
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/70">
                        <Icon className="w-3 h-3" /> {formatEvidenceType(item.evidence_type)}
                      </span>
                      {item.description && <span className="block mt-1 text-sm text-white/60 line-clamp-2">{item.description}</span>}
                    </span>
                    <ChevronRight className="flex-none w-5 h-5 text-[#FFD43B]" />
                  </button>
                );
              })
            )
          )}

          {selectedTab === 'witnesses' && (
            witnesses.length === 0 ? (
              <p className="text-center text-white/50 py-10 lg:col-span-2">{t('invest.noWitnesses')}</p>
            ) : (
              <>
                <p className="text-sm text-white/60 px-1 lg:col-span-2">{t('invest.tapWitness')}</p>
                {witnesses.map(witness => {
                  const count = getWitnessInteractions(witness.id).length;
                  return (
                    <button
                      key={witness.id}
                      onClick={() => setSelectedWitness(witness)}
                      className="w-full flex items-center gap-3 rounded-2xl bg-black/65 border border-white/15 backdrop-blur-sm p-3 text-start border-b-4 border-b-white/25 active:translate-y-0.5 active:border-b-2 transition-all"
                    >
                      <InitialsAvatar name={witness.name} size="lg" />
                      <span className="flex-1 min-w-0">
                        <span className="block font-bold text-white leading-tight truncate">{witness.name}</span>
                        <span className="block text-sm text-white/60 capitalize truncate">{witness.role}</span>
                        <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          count > 0 ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300' : 'bg-white/10 text-white/55'
                        }`}>
                          {count > 0 && <Check className="w-3 h-3" />}
                          {count > 0 ? t('invest.questionsAsked', { count }) : t('invest.notInterviewed')}
                        </span>
                      </span>
                      <ChevronRight className="flex-none w-5 h-5 text-[#FFD43B]" />
                    </button>
                  );
                })}
              </>
            )
          )}
        </div>

        <div className="flex-none px-4 pt-2" style={safeBottom}>
          <p className="text-center text-[11px] font-bold tracking-wider text-white/45 mb-1.5">
            {witnesses.length > 0 ? t('invest.progress', { done: interviewedCount, total: witnesses.length, count: totalQuestions }) : t('invest.ready')}
          </p>
          {liveReady?.opponentReady && !liveReady.iAmReady && (
            <p role="status" className="mb-2 rounded-full bg-emerald-500/20 border border-emerald-400/50 px-4 py-1.5 text-center text-sm font-bold text-emerald-300">
              {t('extra.opponentReady', { name: liveReady.opponentName })}
            </p>
          )}
          {liveReady?.iAmReady && !liveReady.opponentReady ? (
            <button
              disabled
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#FFD43B] text-black font-game text-2xl py-3 border-b-[6px] border-[#B8860B] opacity-60 grayscale"
            >
              {t('extra.waitingFor', { name: liveReady.opponentName.toUpperCase() })}
            </button>
          ) : (
          <button
            onClick={onProceedToTrial}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#FFD43B] text-black font-game text-3xl py-3 border-b-[6px] border-[#B8860B] active:translate-y-1 active:border-b-2 transition-all"
          >
            {t('invest.proceed')}
            <ArrowRight className="w-6 h-6" />
          </button>
          )}
        </div>
      </div>

      {reviewModals}
    </div>
  );
}

/* ───────────── Review modals (shared by both entry paths) ───────────── */

function CaseBriefModal({
  caseForReview,
  defendantName,
  onReject,
  onAccept
}: {
  caseForReview: Case;
  defendantName: string;
  onReject: () => void;
  onAccept: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#14161f] border border-white/10 text-white">
        <div className="flex-1 min-h-0 overflow-y-auto p-5">
          <span className="inline-block rounded-full bg-[#FFD43B] text-black px-3 py-1 text-[11px] font-black tracking-[0.15em]">{t('invest.brief')}</span>
          <h2 className="font-game text-4xl leading-none mt-3">{caseForReview.title}</h2>
          <p className="mt-3 text-[15px] text-white/75 leading-relaxed whitespace-pre-line">{caseForReview.description}</p>
          {caseForReview.case_summary && (
            <p className="mt-3 text-[15px] text-white/75 leading-relaxed whitespace-pre-line">{caseForReview.case_summary}</p>
          )}
          <div className="mt-4 rounded-2xl bg-white/5 border border-white/15 p-3 text-center">
            <span className="font-bold text-[#FFD43B]">{defendantName}</span>
            <span className="text-white/75">{t('invest.requested')}</span>
          </div>
        </div>
        <div className="flex-none grid grid-cols-2 gap-3 p-5 pt-3 border-t border-white/10">
          <button onClick={onReject} className="rounded-xl bg-white/10 border border-white/20 text-white font-game text-2xl py-3">
            {t('preview.reject')}
          </button>
          <button
            onClick={onAccept}
            className="rounded-xl bg-[#FFD43B] text-black font-game text-2xl py-3 border-b-[5px] border-[#B8860B] active:translate-y-0.5 active:border-b-2 transition-all"
          >
            {t('preview.accept')}
          </button>
        </div>
      </div>
    </div>
  );
}

function AcceptedModal({ defendantName, onBegin }: { defendantName: string; onBegin: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#14161f] border border-white/10 text-white p-6 text-center" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 24px)' }}>
        <span className="mx-auto flex items-center justify-center w-16 h-16 rounded-full bg-[#FFD43B] text-black">
          <Check className="w-9 h-9" strokeWidth={3} />
        </span>
        <h2 className="logo-gold font-game text-4xl leading-none mt-4">{t('invest.onCase')}</h2>
        <p className="mt-2 text-white/75"><Trans i18nKey="invest.representing" values={{ name: defendantName }} components={{ name: <span className="font-bold text-white" /> }} /></p>

        <ul className="mt-4 space-y-2 text-start">
          {[t('invest.plan1'), t('invest.plan2'), t('invest.task3')].map((task, i) => (
            <li key={task} className="flex items-center gap-3 rounded-2xl bg-white/5 border border-white/10 p-3">
              <span className="flex-none flex items-center justify-center w-7 h-7 rounded-full bg-[#FFD43B] text-black font-black text-sm">{i + 1}</span>
              <span className="font-semibold">{task}</span>
            </li>
          ))}
        </ul>

        <p className="mt-3 text-sm italic text-white/50">{t('invest.waiting')}</p>
        <button
          onClick={onBegin}
          className="mt-4 w-full rounded-2xl bg-[#FFD43B] text-black font-game text-3xl py-3 border-b-[6px] border-[#B8860B] active:translate-y-1 active:border-b-2 transition-all"
        >
          {t('invest.begin')}
        </button>
      </div>
    </div>
  );
}
