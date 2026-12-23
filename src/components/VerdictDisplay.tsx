import { useTranslation } from 'react-i18next';
import { rankTitle as rankTitleOf, translateRankTitle } from '../lib/displayName';
import DemandRulings, { type DemandRulingRow } from './DemandRulings';
import { useState, useEffect } from 'react';
import { appAlert } from '../lib/appDialog';
import { ArrowLeft, CheckCircle, FileText, Home, Share2, XCircle } from 'lucide-react';
import type { Verdict, TrialEvent, PlayerRole, CaseSession } from '../types';
import { db } from '../lib/database';
import CoinAmount from './CoinAmount';
import WinCelebration from './WinCelebration';
import { didPlayerWin, playerCaseScore, verdictText } from '../lib/verdictUtils';
import TranscriptViewer from './TranscriptViewer';
import { JuryVoteHistory } from './JuryDeliberation';
import AvatarFace from './AvatarFace';
import SceneBackdrop from './SceneBackdrop';
import { gameButton, PANEL_SOFT } from './ui';
import { useAuth } from '../contexts/AuthContext';
import { useVerdictAppeal } from '../lib/useVerdictAppeal';
import { FREE_CREDITS } from '../lib/plans';
import AppealPanel from './AppealPanel';
import AppealForm from './AppealForm';
import AppealResponseForm from './AppealResponseForm';
import { getUserAvatar } from '../lib/avatars';
import { LEVELS, getLevelForWins, getNextLevel, getRankProgress } from '../lib/levels';
import type { JuryRound } from '../lib/ai/trialAI';
import { renderVerdictCard, shareVerdictCard } from '../lib/shareVerdictImage';

interface VerdictDisplayProps {
  verdict: Verdict;
  caseTitle: string;
  currentLevel: string;
  playerRole: PlayerRole;
  /** Cases won so far (after this one): shows rank progress and a NEW RANK badge. */
  wins?: number;
  onReturnHome: () => void;
  /** Back arrow in the corner (goes where Return Home goes). */
  onBack?: () => void;
  /** The judge granted an appeal and the case is back at the start of the pre-trial. */
  onReopenCase?: (session: CaseSession) => void;
  /** A guest has used their free game: opens the free account sign-up. */
  onCreateAccount?: () => void;
}

export default function VerdictDisplay({ verdict, caseTitle, currentLevel, playerRole, wins, onReturnHome, onBack, onReopenCase, onCreateAccount }: VerdictDisplayProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  // isWin reflects whether the PLAYER won their case, not the raw AI
  // outcome field (which is an absolute guilty/not-guilty call and means
  // the opposite thing for a defense player vs. a prosecution player).
  const isWin = didPlayerWin(verdict.outcome, playerRole);
  const verdictWord = verdictText(verdict.outcome);
  const appeal = useVerdictAppeal({ verdict, playerRole, playerWon: isWin, userId: user?.id, onReopen: onReopenCase });
  const [shareMessage, setShareMessage] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);
  const [transcriptEvents, setTranscriptEvents] = useState<TrialEvent[]>([]);
  const [loadingTranscript, setLoadingTranscript] = useState(false);
  const [juryRounds, setJuryRounds] = useState<JuryRound[]>([]);
  const [demandResults, setDemandResults] = useState<DemandRulingRow[]>([]);
  const [coinsEarned, setCoinsEarned] = useState<number | null>(null);

  // The server pays the case fee when it records the win; show what this game paid.
  useEffect(() => {
    if (!isWin) return;
    let cancelled = false;
    db.coins.getEarnedForSession(verdict.session_id)
      .then(amount => { if (!cancelled) setCoinsEarned(amount); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [verdict.session_id, isWin]);

  // Jury trials record each juror's ballot per round — show how they voted.
  useEffect(() => {
    let cancelled = false;
    db.sessions.getSession(verdict.session_id)
      .then(sess => {
        const votes = (sess?.session_state as any)?.juryVotes;
        if (!cancelled && Array.isArray(votes)) setJuryRounds(votes as JuryRound[]);
        const rulings = (sess?.session_state as any)?.demandResults;
        if (!cancelled && Array.isArray(rulings)) setDemandResults(rulings as DemandRulingRow[]);
      })
      .catch(err => console.error('Failed to load jury votes:', err));
    return () => { cancelled = true; };
  }, [verdict.session_id]);

  const loadTranscript = async () => {
    if (transcriptEvents.length > 0) {
      setShowTranscript(true);
      return;
    }

    try {
      setLoadingTranscript(true);
      const events = await db.trialEvents.getSessionEvents(verdict.session_id);
      setTranscriptEvents(events);
      setShowTranscript(true);
    } catch (error) {
      console.error('Failed to load transcript:', error);
      void appAlert({ title: t('verdictScreen.errTranscript'), message: t('verdictScreen.tryAgain'), tone: 'error' });
    } finally {
      setLoadingTranscript(false);
    }
  };

  const [sharing, setSharing] = useState(false);

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const blob = await renderVerdictCard({
        won: isWin,
        caseTitle,
        verdictWord,
        roleLabel: t(playerRole === 'prosecution' ? 'roles.prosecution' : 'roles.defense'),
        rankTitle: wins !== undefined ? rankTitleOf(getLevelForWins(wins).level) : translateRankTitle(currentLevel),
        score: appeal.gated ? null : playerScore
      });
      const result = await shareVerdictCard(blob);
      if (result === 'downloaded') {
        setShareMessage(t('verdictScreen.imageSaved'));
        setTimeout(() => setShareMessage(''), 3000);
      }
    } catch (error) {
      console.error('Failed to share verdict:', error);
      void appAlert({ title: t('verdictScreen.errShare'), message: t('verdictScreen.tryAgain'), tone: 'error' });
    } finally {
      setSharing(false);
    }
  };

  // ---- what the player sees ----
  const myAvatar = getUserAvatar(user);
  const rankTitle = wins !== undefined ? rankTitleOf(getLevelForWins(wins).level) : translateRankTitle(currentLevel);
  const rankLevel = wins !== undefined ? getLevelForWins(wins).level : Math.max(1, LEVELS.findIndex(l => l.title === currentLevel) + 1);
  // Wins is already counted for this case, so landing exactly on a rank's threshold means just promoted.
  const rankedUp = isWin && wins !== undefined && LEVELS.some(l => l.level > 1 && l.wins === wins);
  const next = wins !== undefined ? getNextLevel(wins) : null;
  // The stored score rates the prosecution's case; show how strong the court found the player's own side.
  const playerScore = playerCaseScore(verdict.score, playerRole);
  const hasScore = playerScore !== null;

  return (
    <div className="relative min-h-[100dvh] bg-[#0b0d14] overflow-x-hidden">
      <SceneBackdrop />
      {/* Balloons, confetti and the coin pop: whenever this screen shows a win */}
      {isWin && <WinCelebration coins={coinsEarned} />}
      <div
        className="relative z-10 px-4 sm:px-6"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 20px)', paddingBottom: 'max(env(safe-area-inset-bottom), 32px)' }}
      >
        <div className="max-w-2xl mx-auto space-y-5">
          {(onBack ?? onReturnHome) && (
            <button
              type="button"
              onClick={onBack ?? onReturnHome}
              aria-label={t('common.back')}
              className="flex-none flex items-center justify-center w-11 h-11 rounded-full bg-black/55 border border-white/15 text-white active:bg-white/15"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          {/* result */}
          <section className="text-center">
            <div
              className={`mx-auto w-40 h-40 sm:w-48 sm:h-48 rounded-3xl overflow-hidden border-4 ${
                isWin
                  ? 'border-[#FFD43B] shadow-[0_8px_0_#B8860B,0_0_44px_rgba(255,212,59,0.5)]'
                  : 'border-white/30 shadow-[0_8px_0_rgba(0,0,0,0.5)]'
              }`}
            >
              <div className={isWin ? 'w-full h-full' : 'w-full h-full saturate-50 brightness-90'}>
                <AvatarFace config={myAvatar} rank={rankLevel} label={t('settings.avatar.label')} />
              </div>
            </div>
            <h1
              className={`mt-6 font-game text-6xl sm:text-7xl leading-none ${
                isWin ? 'logo-gold' : 'text-[#FF7A7E] drop-shadow-[0_3px_0_rgba(0,0,0,0.6)]'
              }`}
            >
              {isWin ? t('verdictScreen.victory') : t('verdictScreen.defeat')}
            </h1>
            <p className="mt-2 text-white/60">
              {appeal.appealRound > 0 ? t('verdictScreen.deliveredAppeal', { round: appeal.appealRound }) : t('verdictScreen.delivered')}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <span className="rounded-full bg-black/55 border border-white/20 px-4 py-1.5 font-game text-xl leading-none text-white">
                {rankTitle}
              </span>
              {rankedUp && (
                <span className="rounded-full bg-[#FFD43B] px-3 py-1.5 font-game text-xl leading-none text-black shadow-[0_0_18px_rgba(255,212,59,0.55)]">
                  {t('verdictScreen.newRank')}
                </span>
              )}
            </div>
            {coinsEarned !== null && (
              <p className="mt-3 text-lg" aria-label={t('verdictScreen.feeAria', { count: coinsEarned })}>
                <span className="text-white/70">{t('verdictScreen.feeEarned')}</span>
                <CoinAmount amount={coinsEarned} />
              </p>
            )}
            {next && (
              <div className="mt-3 mx-auto max-w-xs">
                <div className="h-2 rounded-full bg-white/15 overflow-hidden" aria-hidden="true">
                  <div className="h-full rounded-full bg-[#FFD43B]" style={{ width: `${Math.round(getRankProgress(wins!) * 100)}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-white/60">
                  {t('landing.nextRank', { count: next.winsNeeded, rank: rankTitleOf(getLevelForWins(wins!).level + 1) })}
                </p>
              </div>
            )}
          </section>

          {/* the decision */}
          <section className={`${PANEL_SOFT} overflow-hidden`}>
            <div className="px-5 py-4 border-b border-white/10">
              <p className="text-xs uppercase tracking-wider text-white/50">{t('verdictScreen.case')}</p>
              <h2 className="text-lg font-semibold text-white leading-snug">{caseTitle}</h2>
            </div>

            <div className="p-5 space-y-6">
              <div>
                <h3 className="font-game text-xl text-white/90 leading-none mb-2">{t('verdictScreen.outcome')}</h3>
                <div
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border ${
                    isWin ? 'bg-[#2EC4B6]/10 border-[#2EC4B6]/40 text-[#5EEAD4]' : 'bg-[#E5484D]/10 border-[#E5484D]/40 text-[#FF9A9D]'
                  }`}
                >
                  {isWin ? <CheckCircle className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
                  <span className="font-semibold">
                    {verdictWord} — {isWin ? t('verdictScreen.youWon') : t('verdictScreen.youLost')}
                  </span>
                </div>
              </div>

              {hasScore && !appeal.gated && (
                <div>
                  <h3 className="font-game text-xl text-white/90 leading-none mb-2">{t('verdictScreen.score')}</h3>
                  <div className="flex items-center gap-4">
                    <div className="flex-1 bg-white/15 rounded-full h-3 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          playerScore! >= 80 ? 'bg-[#2EC4B6]' : playerScore! >= 60 ? 'bg-[#FFD43B]' : 'bg-[#E5484D]'
                        }`}
                        style={{ width: `${playerScore}%` }}
                      />
                    </div>
                    <span className="font-game text-4xl leading-none text-white">{playerScore}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-white/50">{t('verdictScreen.scoreNote')}</p>
                </div>
              )}

              <div>
                <h3 className="font-game text-xl text-white/90 leading-none mb-2">{t('verdictScreen.reasoning')}</h3>
                <div className="rounded-xl bg-black/35 border border-white/10 p-4">
                  <p className="text-white/90 leading-relaxed whitespace-pre-line">{verdict.reasoning}</p>
                </div>
              </div>

              {juryRounds.length > 0 && (
                <div>
                  <h3 className="font-game text-xl text-white/90 leading-none mb-2">{t('verdictScreen.juryVoted')}</h3>
                  <div className="rounded-xl bg-black/35 border border-white/10 p-4">
                    <JuryVoteHistory rounds={juryRounds} />
                  </div>
                </div>
              )}

              {demandResults.length > 1 && (
                <div>
                  <h3 className="font-game text-xl text-white/90 leading-none mb-2">{t('verdictScreen.demandRulings')}</h3>
                  <DemandRulings results={demandResults} playerRole={playerRole} />
                </div>
              )}

              {verdict.evidence_cited && verdict.evidence_cited.length > 0 && (
                <div>
                  <h3 className="font-game text-xl text-white/90 leading-none mb-2">{t('verdictScreen.evidenceCited')}</h3>
                  <div className="flex flex-wrap gap-2">
                    {verdict.evidence_cited.map((exhibit, idx) => (
                      <span key={idx} className="px-3 py-1 rounded-full bg-[#8B5CF6]/15 border border-[#8B5CF6]/40 text-[#C4B5FD] text-sm font-medium">
                        {exhibit}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {!appeal.gated && verdict.missed_opportunities && verdict.missed_opportunities.length > 0 && (
                <div>
                  <h3 className="font-game text-xl text-[#FFD43B] leading-none mb-2">{t('verdictScreen.missed')}</h3>
                  <div className="rounded-xl bg-[#FFD43B]/10 border border-[#FFD43B]/30 p-4">
                    <ul className="space-y-2">
                      {verdict.missed_opportunities.map((opportunity, idx) => (
                        <li key={idx} className="text-white/90 text-sm flex items-start gap-2">
                          <span className="text-[#FFD43B] mt-0.5">•</span>
                          <span>{opportunity}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* what next */}
          <div className="space-y-3">
            {/* A guest has had their one free game: this is the moment to ask them to sign up. */}
            {user?.is_anonymous && onCreateAccount && (
              <section className="rounded-2xl border border-[#FFD43B]/50 bg-[#FFD43B]/10 p-4 text-center" data-testid="guest-signup">
                <h3 className="font-game text-2xl text-white leading-none mb-1">{t('verdictScreen.guestTitle')}</h3>
                <p className="text-sm text-white/80 mb-3">{t('verdictScreen.guestBody', { credits: FREE_CREDITS })}</p>
                <button type="button" onClick={onCreateAccount} className={`${gameButton('gold', 'md')} w-full`}>
                  {t('verdictScreen.guestButton')}
                </button>
              </section>
            )}
            {appeal.showPanel && appeal.stage && (
              <AppealPanel
                stage={appeal.stage}
                last={appeal.last}
                active={appeal.active}
                remaining={appeal.remaining}
                busy={appeal.busy}
                error={appeal.error}
                onAppeal={appeal.openForm}
                onAccept={appeal.accept}
                onReopen={appeal.reopen}
                onRetry={appeal.retry}
                onRespond={appeal.openResponse}
              />
            )}
            {!appeal.gated && (
              <button onClick={onReturnHome} className={`${gameButton('gold', 'md')} w-full`}>
                <Home className="w-6 h-6" />
                {t('verdictScreen.returnCases')}
              </button>
            )}
            <div className={`grid gap-3 ${isWin ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {isWin && (
                <button onClick={handleShare} disabled={sharing} className={gameButton('outline', 'sm')}>
                  <Share2 className="w-5 h-5" />
                  {sharing ? t('verdictScreen.making') : t('verdictScreen.share')}
                </button>
              )}
              <button onClick={loadTranscript} disabled={loadingTranscript} className={gameButton('ghost', 'sm')}>
                <FileText className="w-5 h-5" />
                {loadingTranscript ? t('verdictScreen.loading') : t('verdictScreen.viewTranscript')}
              </button>
            </div>
            {shareMessage && (
              <p role="status" className="text-center text-[#FFD43B] text-sm">
                {shareMessage}
              </p>
            )}
          </div>
        </div>
      </div>

      {showTranscript && (
        <TranscriptViewer events={transcriptEvents} caseTitle={caseTitle} onClose={() => setShowTranscript(false)} />
      )}

      {appeal.responseOpen && appeal.active && (
        <AppealResponseForm
          caseId={appeal.caseId}
          appeal={appeal.active}
          onSubmit={appeal.respond}
          onClose={appeal.closeResponse}
        />
      )}

      {appeal.formOpen && (
        <AppealForm
          caseId={appeal.caseId}
          appealNumber={appeal.nextNumber}
          onSubmit={appeal.submit}
          onClose={appeal.closeForm}
        />
      )}
    </div>
  );
}
