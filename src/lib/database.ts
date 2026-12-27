import { supabase } from './supabase';
import { firstImageUrl } from './caseImages';
import { cached, invalidate, CASE_DATA_TTL_MS } from './dataCache';
import { getCaseTranslation, localizeCaseDetails, localizeCases, localizeEvidence, localizeWitnesses } from './caseTranslations';
import type {
  Case,
  Evidence,
  Witness,
  CaseSession,
  WitnessInteraction,
  TrialEvent,
  Verdict,
  CaseWithDetails,
  SessionWithDetails,
  UserProfile,
  Juror,
  CaseInvitation,
  JurySelection,
  CaseWinner,
  CaseTopWinner,
  PlayerRole
} from '../types';
import { parseFeeBoard, type FeeBoard } from './coins';
import { fetchCreditStatus, startTrialCharge, swapCoinsForCredit } from './credits';

export type HistorySession = CaseSession & {
  cases: { title: string; difficulty?: string } | null;
  verdicts: Verdict[] | Verdict | null;
};

/** What a challenge link shows before you accept it. */
export interface ChallengePreview {
  id: string;
  case_id: string;
  case_title: string | null;
  creator_role: 'defense' | 'prosecution';
  creator_name: string | null;
  status: 'open' | 'matched' | 'cancelled';
  is_public: boolean;
  is_mine: boolean;
  /** You are the person who accepted it. */
  is_opponent?: boolean;
  opponent_name?: string | null;
  /** The game, only given to the two players once it exists. */
  session_id?: string | null;
}


/**
 * A case with no thumbnail of its own borrows the first picture attached to its evidence. A thumbnail that was
 * attached to the case always wins. Best effort: if the evidence can't be read the cases come back unchanged.
 */
async function withEvidenceThumbnails(cases: Case[]): Promise<Case[]> {
  const missing = cases.filter((c) => !c.image_url?.trim()).map((c) => c.id);
  if (!missing.length) return cases;
  try {
    const { data, error } = await supabase
      .from('evidence')
      .select('case_id, file_url, exhibit_label')
      .in('case_id', missing)
      .eq('is_hidden', false)
      .not('file_url', 'is', null)
      .order('exhibit_label', { ascending: true });
    if (error || !data) return cases;
    const byCase = new Map<string, string>();
    for (const row of data as { case_id: string; file_url: string | null }[]) {
      if (byCase.has(row.case_id)) continue;
      const url = firstImageUrl(row.file_url);
      if (url) byCase.set(row.case_id, url);
    }
    if (!byCase.size) return cases;
    return cases.map((c) => (byCase.has(c.id) ? { ...c, image_url: byCase.get(c.id) } : c));
  } catch {
    return cases;
  }
}

export const db = {
  users: {
    async getUserProfile(userId: string): Promise<UserProfile | null> {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) {
        console.error('Error fetching user profile:', error);
        return null;
      }
      return data as UserProfile | null;
    },

    /**
     * Like getUserProfile, but a failed read THROWS instead of looking like "no profile".
     * Callers that decide things from the profile (e.g. the intro wizard) must be able to
     * tell "couldn't load" apart from "has no row yet".
     */
    async fetchUserProfile(userId: string): Promise<UserProfile | null> {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) throw error;
      return data as UserProfile | null;
    },

    async isAdmin(userId: string): Promise<boolean> {
      try {
        const profile = await this.getUserProfile(userId);
        return profile?.is_admin || false;
      } catch (error) {
        console.error('Error checking admin status:', error);
        return false;
      }
    },

    async updateProfile(userId: string, updates: Partial<UserProfile>): Promise<UserProfile> {
      const { data, error } = await supabase
        .from('user_profiles')
        .update(updates as any)
        .eq('user_id', userId)
        .select()
        .single();

      if (error) throw error;
      return data as UserProfile;
    }
  },

  cases: {
    /** Published preset cases. Admin screens pass includeDrafts to also get the hidden ones. */
    async getPresetCases(opts: { fresh?: boolean; includeDrafts?: boolean; raw?: boolean } = {}): Promise<Case[]> {
      const { includeDrafts, raw, ...cacheOpts } = opts;
      const list = await cached(includeDrafts ? 'cases:preset:all' : 'cases:preset', CASE_DATA_TTL_MS, async () => {
        const { data, error } = await supabase
          .from('cases')
          .select('*')
          .eq('is_preset', true)
          // Not-equal to a value no case has keeps every row (admin view); 'draft' hides drafts.
          .neq('status', includeDrafts ? 'none' : 'draft')
          .order('created_at', { ascending: false });

        if (error) throw error;
        return withEvidenceThumbnails((data || []) as Case[]);
      }, cacheOpts);
      // The admin screens save what they load, so they get the English (includeDrafts or raw). Players get their language.
      return includeDrafts || raw ? list : localizeCases(list);
    },

    /** The Case of the Week, picked by the database (it is the one case free of the Pro lock). Null if it can't be read. */
    async getCaseOfTheWeekId(): Promise<string | null> {
      const { data, error } = await (supabase as any).rpc('current_case_of_the_week');
      if (error || typeof data !== 'string') return null;
      return data;
    },

    /** Plays per case (all time and last 7 days) for the Trendy / Popular tabs. Empty if the database function is missing. */
    async getPlayStats(): Promise<Record<string, { plays: number; week: number }>> {
      const { data, error } = await (supabase as any).rpc('case_play_stats');
      if (error || !Array.isArray(data)) return {};
      const out: Record<string, { plays: number; week: number }> = {};
      for (const row of data as { case_id: string; plays: number; plays_7d: number }[]) {
        out[row.case_id] = { plays: Number(row.plays) || 0, week: Number(row.plays_7d) || 0 };
      }
      return out;
    },

    async getUserCases(userId: string): Promise<Case[]> {
      const { data, error } = await supabase
        .from('cases')
        .select('*')
        .eq('created_by', userId)
        .eq('is_preset', false)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return withEvidenceThumbnails((data || []) as Case[]);
    },

    async getUserCasesWithSessionStatus(userId: string): Promise<(Case & { has_sessions: boolean; has_completed_sessions: boolean; current_phase?: string })[]> {
      // Get all user cases
      const cases = await this.getUserCases(userId);

      // Get ongoing sessions for this user (newest first)
      const ongoingSessions = await db.sessions.getOngoingSessions(userId);

      // Create a map of case_id to session info
      const caseSessionMap = new Map<string, { has_sessions: boolean; has_completed_sessions: boolean; current_phase?: string }>();

      // Initialize all cases as having no sessions
      cases.forEach(caseItem => {
        caseSessionMap.set(caseItem.id, { has_sessions: false, has_completed_sessions: false });
      });

      // Update based on ongoing session data
      ongoingSessions.forEach(session => {
        const existing = caseSessionMap.get(session.case_id);
        // Sessions arrive newest first, so the first one seen is the latest
        if (existing && !existing.has_sessions) {
          existing.has_sessions = true;
          existing.current_phase = session.current_phase;
          // Ongoing sessions don't have completed_at set
        }
      });

      // Return cases with session status
      return cases.map(caseItem => ({
        ...caseItem,
        ...caseSessionMap.get(caseItem.id)!
      }));
    },

    async getCaseWithDetails(caseId: string, opts: { fresh?: boolean; raw?: boolean } = {}): Promise<CaseWithDetails | null> {
      const { raw, ...fetchOpts } = opts;
      // The case row and its witnesses rarely change, so they are cached; evidence is read live
      // every time because discovering evidence changes it during play.
      const caseData = await cached<Case | null>(`cases:row:${caseId}`, CASE_DATA_TTL_MS, async () => {
        const { data, error } = await supabase.from('cases').select('*').eq('id', caseId).maybeSingle();
        if (error) throw error;
        return (data as any as Case | null) ?? null;
      }, fetchOpts);
      if (!caseData) return null;

      const { data: evidence, error: evidenceError } = await supabase
        .from('evidence')
        .select('*')
        .eq('case_id', caseId)
        .order('created_at', { ascending: true });

      if (evidenceError) throw evidenceError;

      const witnesses = await db.witnesses.getCaseWitnesses(caseId, { ...fetchOpts, raw: true });

      const details: CaseWithDetails = {
        ...caseData,
        evidence: (evidence || []) as Evidence[],
        witnesses
      };
      return raw ? details : localizeCaseDetails(details);
    },

    async createCase(caseData: Omit<Case, 'id' | 'created_at' | 'updated_at'>): Promise<Case> {
      const { data, error } = await supabase
        .from('cases')
        .insert([caseData as any])
        .select()
        .single();

      if (error) throw error;
      invalidate('cases:');
      return data as Case;
    },

    async updateCase(caseId: string, updates: Partial<Case>): Promise<Case> {
      const { data, error } = await supabase
        .from('cases')
        .update({ ...updates, updated_at: new Date().toISOString() } as any)
        .eq('id', caseId)
        .select()
        .single();

      if (error) throw error;
      invalidate('cases:');
      return data as Case;
    },

    async deleteCase(caseId: string): Promise<void> {
      const { error } = await supabase
        .from('cases')
        .delete()
        .eq('id', caseId);

      if (error) throw error;
      invalidate('cases:');
      invalidate('witnesses:');
    },

    async getNextExhibitLabel(caseId: string): Promise<string> {
      const { data, error } = await supabase
        .rpc('get_next_exhibit_label', { case_uuid: caseId });

      if (error) throw error;
      return data || 'Exhibit A';
    }
  },

  evidence: {
    async getCaseEvidence(caseId: string, includeHidden = false, opts: { raw?: boolean } = {}): Promise<Evidence[]> {
      let query = supabase
        .from('evidence')
        .select('*')
        .eq('case_id', caseId);

      if (!includeHidden) {
        query = query.eq('is_hidden', false);
      }

      const { data, error } = await query.order('created_at', { ascending: true });

      if (error) throw error;
      const list = (data || []) as Evidence[];
      return opts.raw ? list : localizeEvidence(list, await getCaseTranslation(caseId));
    },

    async addEvidence(evidenceData: Omit<Evidence, 'id' | 'created_at'>): Promise<Evidence> {
      const { data, error } = await supabase
        .from('evidence')
        .insert([evidenceData as any])
        .select()
        .single();

      if (error) throw error;
      return data as Evidence;
    },

    async updateEvidence(evidenceId: string, updates: Partial<Evidence>): Promise<Evidence> {
      const { data, error } = await supabase
        .from('evidence')
        .update(updates as any)
        .eq('id', evidenceId)
        .select()
        .single();

      if (error) throw error;
      return data as Evidence;
    },

    async discoverEvidence(evidenceId: string): Promise<Evidence> {
      const { data, error } = await supabase
        .from('evidence')
        .update({
          is_hidden: false,
          discovered_at: new Date().toISOString()
        })
        .eq('id', evidenceId)
        .select()
        .single();

      if (error) throw error;
      // The screens swap this row in for the one they hold, so it must stay in the player's language.
      const row = data as Evidence;
      const [localized] = localizeEvidence([row], await getCaseTranslation(row.case_id));
      return localized;
    },

    async deleteEvidence(evidenceId: string): Promise<void> {
      const { error } = await supabase
        .from('evidence')
        .delete()
        .eq('id', evidenceId);

      if (error) throw error;
    }
  },

  witnesses: {
    async getCaseWitnesses(caseId: string, opts: { fresh?: boolean; raw?: boolean } = {}): Promise<Witness[]> {
      const { raw, ...cacheOpts } = opts;
      const list = await cached(`witnesses:${caseId}`, CASE_DATA_TTL_MS, async () => {
        const { data, error } = await supabase
          .from('witnesses')
          .select('*')
          .eq('case_id', caseId)
          .order('created_at', { ascending: true });

        if (error) throw error;
        return (data || []) as Witness[];
      }, cacheOpts);
      return raw ? list : localizeWitnesses(list, await getCaseTranslation(caseId));
    },

    async addWitness(witnessData: Omit<Witness, 'id' | 'created_at'>): Promise<Witness> {
      const { data, error } = await supabase
        .from('witnesses')
        .insert([witnessData as any])
        .select()
        .single();

      if (error) throw error;
      invalidate('witnesses:');
      return data as Witness;
    },

    async updateWitness(witnessId: string, updates: Partial<Witness>): Promise<Witness> {
      const { data, error } = await supabase
        .from('witnesses')
        .update(updates as any)
        .eq('id', witnessId)
        .select()
        .single();

      if (error) throw error;
      invalidate('witnesses:');
      return data as Witness;
    },

    async deleteWitness(witnessId: string): Promise<void> {
      const { error } = await supabase
        .from('witnesses')
        .delete()
        .eq('id', witnessId);

      if (error) throw error;
      invalidate('witnesses:');
    }
  },

  challenges: {
    /**
     * Opens a challenge. Public ones are listed on the Challenge board for anyone to accept; private ones
     * are never listed and are joined only through their link (see lib/challengeLink).
     */
    async createChallenge(
      caseId: string,
      creatorUserId: string,
      creatorRole: 'defense' | 'prosecution',
      options: { isPublic?: boolean; allowSpectators?: boolean } = {}
    ) {
      const isPublic = options.isPublic ?? true;
      const { data, error } = await supabase
        .from('case_challenges')
        .insert([{
          case_id: caseId,
          creator_user_id: creatorUserId,
          creator_role: creatorRole,
          status: 'open',
          is_public: isPublic,
          // Public matches have always allowed spectators; private ones only if the creator says so.
          allow_spectators: options.allowSpectators ?? isPublic
        } as any])
        .select()
        .single();

      if (error) throw error;
      return data;
    },

    /** What a challenge link points at (case, side, who is asking), or null if it doesn't exist. */
    async getChallengePreview(challengeId: string): Promise<ChallengePreview | null> {
      const { data, error } = await (supabase as any).rpc('get_challenge_preview', { p_id: challengeId });
      if (error) throw error;
      return (data as ChallengePreview | null) ?? null;
    },

    async listOpenChallenges() {
      const { data, error } = await supabase
        .from('case_challenges')
        .select('*, cases(title)')
        .eq('status', 'open')
        // Private challenges never appear in the list (the database hides them too).
        .eq('is_public', true)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data || []).map((row: any) => ({
        ...row,
        case_title: row.cases?.title
      }));
    },

    async getMyChallenges(userId: string) {
      const { data, error } = await supabase
        .from('case_challenges')
        .select('*, cases(title)')
        .or(`creator_user_id.eq.${userId},opponent_user_id.eq.${userId}`)
        .neq('status', 'cancelled')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data || []).map((row: any) => ({
        ...row,
        case_title: row.cases?.title
      }));
    },

    async cancelChallenge(challengeId: string) {
      const { error } = await supabase
        .from('case_challenges')
        .update({ status: 'cancelled' })
        .eq('id', challengeId)
        .eq('status', 'open');

      if (error) throw error;
    },

    // Accepts a challenge, once. The database takes the open seat, creates the shared game and links it
    // in one step (so a challenge can never end up accepted with no game), and calling it again as the
    // same person just hands the game back. Anyone else is told it was already accepted.
    async joinChallenge(challengeId: string) {
      const { data, error } = await (supabase as any).rpc('accept_challenge', { p_id: challengeId });
      if (error || !data) {
        throw new Error(error?.message || 'This challenge was just taken by someone else. Try another one.');
      }
      return data as CaseSession;
    },

    /** Which of these games are still being played (not finished). */
    async getActiveSessionIds(sessionIds: string[]): Promise<string[]> {
      if (!sessionIds.length) return [];
      const { data, error } = await supabase
        .from('case_sessions')
        .select('id')
        .in('id', sessionIds)
        .is('completed_at', null);
      if (error) throw error;
      return (data || []).map((r: any) => r.id as string);
    }
  },

  sessions: {
    async createSession(caseId: string, userId: string): Promise<CaseSession> {
      const { data, error } = await supabase
        .from('case_sessions')
        .insert([{
          case_id: caseId,
          user_id: userId,
          current_phase: 'setup',
          evidence_filed: false,
          witnesses_locked: false,
          session_state: {}
        }])
        .select()
        .single();

      if (error) throw error;
      return data as CaseSession;
    },

    // "Pass & play": one account, one device, two humans taking turns.
    // Reuses the existing isMultiplayer session shape (so all the
    // multiplayer turn-tracking code already works unchanged) but both
    // seats belong to the same user — Courtroom.tsx uses the extra
    // sameDevicePlay flag to know to keep the input open for both sides
    // instead of expecting a second logged-in device.
    async createSameDevicePlaySession(caseId: string, userId: string, creatorRole: PlayerRole, allowSpectators: boolean = false): Promise<CaseSession> {
      const prosecutionUserId = userId;
      const defenseUserId = userId;
      const { data, error } = await supabase
        .from('case_sessions')
        .insert([{
          case_id: caseId,
          user_id: userId,
          current_phase: 'investigation',
          evidence_filed: false,
          witnesses_locked: false,
          allow_spectators: allowSpectators,
          session_state: {
            isMultiplayer: true,
            sameDevicePlay: true,
            creatorRole,
            prosecutionUserId,
            defenseUserId
          }
        }])
        .select()
        .single();

      if (error) throw error;
      return data as CaseSession;
    },

    /**
     * Merges a few keys into the shared game state (and can move the game to the next phase) in one
     * atomic step, so two players writing at the same moment never overwrite each other.
     */
    async mergeState(sessionId: string, patch: Record<string, unknown>, phase?: string, trialPhase?: number): Promise<CaseSession> {
      const { data, error } = await (supabase as any).rpc('merge_session_state', {
        p_session: sessionId,
        p_patch: patch,
        p_phase: phase ?? null,
        p_trial_phase: trialPhase ?? null
      });
      if (error || !data) throw new Error(error?.message || 'Could not update the game.');
      return data as CaseSession;
    },

    async getSession(sessionId: string): Promise<CaseSession | null> {
      const { data, error } = await supabase
        .from('case_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle();

      if (error) throw error;
      return data as CaseSession | null;
    },

    async getUserSessions(userId: string): Promise<CaseSession[]> {
      const { data, error } = await supabase
        .from('case_sessions')
        .select('*')
        .eq('user_id', userId)
        .order('started_at', { ascending: false });

      if (error) throw error;
      return (data || []) as CaseSession[];
    },

    /** Every finished game this player took part in, newest first, with the case and the verdict. */
    async getCaseHistory(userId: string): Promise<HistorySession[]> {
      const { data, error } = await supabase
        .from('case_sessions')
        .select('*, cases(title, difficulty), verdicts(*)')
        .or(`user_id.eq.${userId},opposing_counsel_user_id.eq.${userId}`)
        .not('completed_at', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(200);

      if (error) throw error;
      return (data || []) as unknown as HistorySession[];
    },

    /** Finished online games where the other player has appealed and this player still has to answer. */
    async getAppealRequests(userId: string): Promise<HistorySession[]> {
      const { data, error } = await supabase
        .from('case_sessions')
        .select('*, cases(title, difficulty), verdicts(*)')
        .eq('session_state->>appealAwaiting', userId)
        .order('updated_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      return (data || []) as unknown as HistorySession[];
    },

    async getOngoingSessions(userId: string): Promise<CaseSession[]> {
      // Also match sessions where this user is the second player in a
      // multiplayer match (opposing_counsel_user_id) — otherwise the
      // person who joined someone else's challenge/invite would never
      // see the session again after leaving it (e.g. a page refresh).
      const { data, error } = await supabase
        .from('case_sessions')
        .select('*, cases(*)')
        .or(`user_id.eq.${userId},opposing_counsel_user_id.eq.${userId}`)
        .is('completed_at', null)
        .order('updated_at', { ascending: false });

      if (error) throw error;

      // Every ongoing game, most recently played first. A player can have
      // several games of the same case running at once (e.g. one vs the AI
      // and one on the same device), so there is no per-case collapsing here.
      const sessions = (data || []) as CaseSession[];
      // Each game's case card borrows the first evidence picture when the case has no thumbnail.
      const embedded = sessions.map((row: any) => row.cases).filter(Boolean) as Case[];
      const withThumbs = await withEvidenceThumbnails(embedded);
      const byId = new Map(withThumbs.map((c) => [c.id, c]));
      return sessions.map((row: any) => (row.cases && byId.has(row.cases.id) ? { ...row, cases: byId.get(row.cases.id) } : row)) as CaseSession[];
    },

    async getCompletedSessionForCase(userId: string, caseId: string): Promise<CaseSession | null> {
      const { data, error } = await supabase
        .from('case_sessions')
        .select('*')
        .eq('user_id', userId)
        .eq('case_id', caseId)
        .not('completed_at', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      return data as CaseSession | null;
    },

    async getSessionWithDetails(sessionId: string): Promise<SessionWithDetails | null> {
      const { data: session, error: sessionError } = await supabase
        .from('case_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle();

      if (sessionError) throw sessionError;
      if (!session) return null;

      const { data: caseData, error: caseError } = await supabase
        .from('cases')
        .select('*')
        .eq('id', session.case_id)
        .single();

      if (caseError) throw caseError;

      const { data: interactions, error: interactionsError } = await supabase
        .from('witness_interactions')
        .select('*')
        .eq('session_id', sessionId)
        .order('asked_at', { ascending: true });

      if (interactionsError) throw interactionsError;

      const { data: events, error: eventsError } = await supabase
        .from('trial_events')
        .select('*')
        .eq('session_id', sessionId)
        .order('timestamp', { ascending: true });

      if (eventsError) throw eventsError;

      const { data: verdict, error: verdictError } = await supabase
        .from('verdicts')
        .select('*')
        .eq('session_id', sessionId)
        .maybeSingle();

      if (verdictError) throw verdictError;

      return {
        ...(session as any as CaseSession),
        case: caseData as any as Case,
        interactions: (interactions || []) as WitnessInteraction[],
        trial_events: (events || []) as TrialEvent[],
        verdict: (verdict as any as Verdict) || undefined
      };
    },

    async updateSession(sessionId: string, updates: Partial<CaseSession>): Promise<CaseSession> {
      const { data, error } = await supabase
        .from('case_sessions')
        .update({ ...updates, updated_at: new Date().toISOString() } as any)
        .eq('id', sessionId)
        .select()
        .single();

      if (error) throw error;
      return data as CaseSession;
    }
  },

  interactions: {
    async addInteraction(interaction: Omit<WitnessInteraction, 'id' | 'asked_at'>): Promise<WitnessInteraction> {
      const { data, error } = await supabase
        .from('witness_interactions')
        .insert([interaction as any])
        .select()
        .single();

      if (error) throw error;
      return data as WitnessInteraction;
    },

    async getSessionInteractions(sessionId: string): Promise<WitnessInteraction[]> {
      const { data, error } = await supabase
        .from('witness_interactions')
        .select('*')
        .eq('session_id', sessionId)
        .order('asked_at', { ascending: true });

      if (error) throw error;
      return (data || []) as WitnessInteraction[];
    }
  },

  trialEvents: {
    async addEvent(event: Omit<TrialEvent, 'id' | 'timestamp'>): Promise<TrialEvent> {
      const { data, error } = await supabase
        .from('trial_events')
        .insert([event as any])
        .select()
        .single();

      if (error) throw error;
      return data as TrialEvent;
    },

    async getSessionEvents(sessionId: string): Promise<TrialEvent[]> {
      const { data, error } = await supabase
        .from('trial_events')
        .select('*')
        .eq('session_id', sessionId)
        .order('timestamp', { ascending: true });

      if (error) throw error;
      return (data || []) as TrialEvent[];
    },

    /** Translations of this game's lines into `lang`, as trial event id -> text. */
    async getTranslations(sessionId: string, lang: string): Promise<Map<string, string>> {
      const { data, error } = await (supabase as any)
        .from('trial_event_translations')
        .select('event_id, content, trial_events!inner(session_id)')
        .eq('lang', lang)
        .eq('trial_events.session_id', sessionId);
      if (error) throw error;
      const out = new Map<string, string>();
      for (const row of (data || []) as { event_id: string; content: string }[]) out.set(row.event_id, row.content);
      return out;
    },

    /** Saves a translation of a line. The first one saved for a line and language stays (a repeat is ignored). */
    async saveTranslation(eventId: string, lang: string, content: string): Promise<void> {
      const { error } = await (supabase as any)
        .from('trial_event_translations')
        .insert({ event_id: eventId, lang, content });
      if (error && error.code !== '23505') throw error;
    },

    async deleteSessionEvents(sessionId: string): Promise<void> {
      const { error } = await supabase
        .from('trial_events')
        .delete()
        .eq('session_id', sessionId);

      if (error) throw error;
    }
  },

  verdicts: {
    /**
     * Saves the verdict through the server (`submit_verdict`), which checks the trial really happened before it
     * can credit a win. Direct inserts into `verdicts` are no longer allowed. Safe to call again for the same
     * session: the verdict already saved is returned.
     */
    async createVerdict(verdict: Omit<Verdict, 'id' | 'delivered_at'>, opts: { forfeit?: boolean } = {}): Promise<Verdict> {
      const { data, error } = await (supabase as any).rpc('submit_verdict', {
        p_session_id: verdict.session_id,
        p_outcome: verdict.outcome,
        p_reasoning: verdict.reasoning,
        p_evidence_cited: verdict.evidence_cited ?? [],
        p_score: verdict.score ?? null,
        p_witness_performance: verdict.witness_performance ?? null,
        p_missed_opportunities: verdict.missed_opportunities ?? null,
        p_forfeit: !!opts.forfeit
      });

      if (error) throw error;
      return data as Verdict;
    },

    async getSessionVerdict(sessionId: string): Promise<Verdict | null> {
      const { data, error } = await supabase
        .from('verdicts')
        .select('*')
        .eq('session_id', sessionId)
        .maybeSingle();

      if (error) throw error;
      return data as Verdict | null;
    }
  },

  jurors: {
    async getAllJurors(): Promise<Juror[]> {
      const { data, error } = await supabase
        .from('jurors')
        .select('*')
        .order('name', { ascending: true });

      if (error) throw error;
      return (data || []) as Juror[];
    },

    async getJurorsByIds(ids: string[]): Promise<Juror[]> {
      if (ids.length === 0) return [];
      const { data, error } = await supabase
        .from('jurors')
        .select('*')
        .in('id', ids);

      if (error) throw error;
      return (data || []) as Juror[];
    },

    async getRandomJurors(count: number): Promise<Juror[]> {
      const { data, error } = await supabase
        .from('jurors')
        .select('*')
        .limit(count * 2);

      if (error) throw error;

      const shuffled = ((data || []) as Juror[]).sort(() => Math.random() - 0.5);
      return shuffled.slice(0, count);
    }
  },

  jurySelections: {
    async addJurySelection(selection: Omit<JurySelection, 'id' | 'created_at'>): Promise<JurySelection> {
      const { data, error } = await supabase
        .from('jury_selections')
        .insert([selection as any])
        .select()
        .single();

      if (error) throw error;
      return data as JurySelection;
    },

    async getSessionJurySelections(sessionId: string): Promise<JurySelection[]> {
      const { data, error } = await supabase
        .from('jury_selections')
        .select('*')
        .eq('session_id', sessionId)
        .order('selection_order', { ascending: true });

      if (error) throw error;
      return (data || []) as JurySelection[];
    },

    async removeJurySelection(selectionId: string): Promise<void> {
      const { error } = await supabase
        .from('jury_selections')
        .delete()
        .eq('id', selectionId);

      if (error) throw error;
    },

    async clearSessionJury(sessionId: string): Promise<void> {
      const { error } = await supabase
        .from('jury_selections')
        .delete()
        .eq('session_id', sessionId);

      if (error) throw error;
    }
  },

  invitations: {
    async createInvitation(caseId: string, inviterUserId: string, inviterRole: PlayerRole, inviteeEmail: string, allowSpectators: boolean = false): Promise<CaseInvitation> {
      const { data, error } = await supabase
        .from('case_invitations')
        .insert([{
          case_id: caseId,
          inviter_user_id: inviterUserId,
          inviter_role: inviterRole,
          invitee_email: inviteeEmail.trim().toLowerCase(),
          allow_spectators: allowSpectators,
          status: 'pending'
        }])
        .select('*, cases(title)')
        .single();

      if (error) throw error;
      return { ...(data as any), case_title: (data as any)?.cases?.title } as CaseInvitation;
    },

    // Invitations sent by this user, plus any already claimed by them
    // (invitee_user_id set once they've accepted/declined at least once).
    async getInvitationsByUser(userId: string): Promise<CaseInvitation[]> {
      const { data, error } = await supabase
        .from('case_invitations')
        .select('*, cases(title)')
        .or(`inviter_user_id.eq.${userId},invitee_user_id.eq.${userId}`)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return ((data || []) as any[]).map(row => ({ ...row, case_title: row.cases?.title }));
    },

    // Pending invitations addressed to this email that haven't been
    // claimed by a user_id yet — the "you've been invited" inbox.
    async getInvitationsByEmail(email: string): Promise<CaseInvitation[]> {
      const { data, error } = await supabase
        .from('case_invitations')
        .select('*, cases(title)')
        .eq('invitee_email', email.trim().toLowerCase())
        .eq('status', 'pending')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return ((data || []) as any[]).map(row => ({ ...row, case_title: row.cases?.title }));
    },

    async declineInvitation(invitationId: string, userId: string): Promise<void> {
      const { error } = await supabase
        .from('case_invitations')
        .update({ status: 'declined', invitee_user_id: userId })
        .eq('id', invitationId)
        .eq('status', 'pending');

      if (error) throw error;
    },

    async cancelInvitation(invitationId: string): Promise<void> {
      const { error } = await supabase
        .from('case_invitations')
        .update({ status: 'declined' })
        .eq('id', invitationId)
        .eq('status', 'pending');

      if (error) throw error;
    },

    // Accepts a pending invite: claims it, creates the shared session
    // with the invitee on the opposite side from the inviter, and links
    // the session back to the invitation. Mirrors challenges.joinChallenge.
    async acceptInvitation(invitationId: string, joinerUserId: string): Promise<CaseSession> {
      const { data: invitation, error: fetchError } = await supabase
        .from('case_invitations')
        .select('*')
        .eq('id', invitationId)
        .single();
      if (fetchError) throw fetchError;
      if (!invitation || invitation.status !== 'pending') {
        throw new Error('This invitation is no longer available — it may have already been accepted or declined.');
      }
      if (invitation.inviter_user_id === joinerUserId) {
        throw new Error("You can't accept your own invitation.");
      }

      const { data: claimed, error: claimError } = await supabase
        .from('case_invitations')
        .update({ status: 'accepted', invitee_user_id: joinerUserId, accepted_at: new Date().toISOString() })
        .eq('id', invitationId)
        .eq('status', 'pending') // guards against a double-accept race
        .select()
        .single();
      if (claimError || !claimed) {
        throw new Error('This invitation was just handled elsewhere. Refresh and try again.');
      }

      const inviterRole = claimed.inviter_role as 'defense' | 'prosecution';
      const prosecutionUserId = inviterRole === 'prosecution' ? claimed.inviter_user_id : joinerUserId;
      const defenseUserId = inviterRole === 'defense' ? claimed.inviter_user_id : joinerUserId;

      const { data: session, error: sessionError } = await supabase
        .from('case_sessions')
        .insert([{
          case_id: claimed.case_id,
          user_id: claimed.inviter_user_id,
          opposing_counsel_user_id: joinerUserId,
          current_phase: 'investigation',
          evidence_filed: false,
          witnesses_locked: false,
          allow_spectators: !!claimed.allow_spectators,
          session_state: {
            isMultiplayer: true,
            prosecutionUserId,
            defenseUserId
          }
        }])
        .select()
        .single();
      if (sessionError) throw sessionError;

      const { error: linkError } = await supabase
        .from('case_invitations')
        .update({ session_id: session.id })
        .eq('id', invitationId);
      if (linkError) throw linkError;

      return session as CaseSession;
    }
  },

  credits: {
    /** Trial credits left and what this plan may start. Null when it can't be read. */
    getStatus: fetchCreditStatus,
    /** Charges the credits for a game (once per game) and checks the plan allows it. */
    startTrial: startTrialCharge,
    /** Takes the coins for one credit and adds the credit (at most 2 a day). */
    swapCoins: swapCoinsForCredit
  },

  coins: {
    /** The signed-in player's coin balance. Null if it can't be read (e.g. the database function is missing). */
    async getBalance(): Promise<number | null> {
      const { data, error } = await (supabase as any).rpc('coin_balance');
      if (error) return null;
      return Math.max(0, Number(data) || 0);
    },

    /** The fee of each side for every case, as this player would be paid. Empty if the function is missing. */
    async getFeeBoard(): Promise<FeeBoard> {
      const { data, error } = await (supabase as any).rpc('case_fee_board');
      if (error) return {};
      return parseFeeBoard(data);
    },

    /** Coins this player was paid for one game, or null if none. */
    async getEarnedForSession(sessionId: string): Promise<number | null> {
      const { data, error } = await (supabase as any)
        .from('coin_ledger')
        .select('amount')
        .eq('session_id', sessionId)
        .eq('reason', 'case_win')
        .maybeSingle();
      if (error || !data) return null;
      const amount = Number((data as { amount: number }).amount) || 0;
      return amount > 0 ? amount : null;
    }
  },

  caseWinners: {
    /**
     * Records a win. Returns null when this game was already recorded for the
     * player (unique user+session), so a verdict that fires twice can never
     * count twice.
     */
    async addWinner(winner: Omit<CaseWinner, 'id' | 'won_at'>): Promise<CaseWinner | null> {
      const { data, error } = await supabase
        .from('case_winners')
        .insert([winner as any])
        .select()
        .single();

      if (error) {
        if ((error as any).code === '23505') return null;
        throw error;
      }
      return data as CaseWinner;
    },

    /** Total recorded wins for a player — the source of truth for their win count. */
    async countUserWins(userId: string): Promise<number> {
      const { count, error } = await supabase
        .from('case_winners')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId);

      if (error) throw error;
      return count || 0;
    },

    /** One row per player: most wins first, then whoever won most recently. */
    async getCaseTopWinners(caseId: string, limit: number = 50): Promise<CaseTopWinner[]> {
      const { data, error } = await (supabase as any).rpc('get_case_top_winners', {
        p_case_id: caseId,
        p_limit: limit
      });

      if (error) throw error;
      return ((data || []) as any[]).map(row => ({
        user_id: row.user_id,
        username: row.username,
        level_achieved: row.level_achieved,
        wins: Number(row.wins),
        best_score: row.best_score ?? 0,
        last_won_at: row.last_won_at
      }));
    },

    async getCaseWinners(caseId: string): Promise<CaseWinner[]> {
      const { data, error } = await supabase
        .from('case_winners')
        .select('*')
        .eq('case_id', caseId)
        .order('won_at', { ascending: false });

      if (error) throw error;
      return (data || []) as CaseWinner[];
    },

    async getCaseLeaderboard(caseId: string, limit: number = 10): Promise<CaseWinner[]> {
      const { data, error } = await supabase
        .from('case_winners')
        .select('*')
        .eq('case_id', caseId)
        .order('verdict_score', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return (data || []) as CaseWinner[];
    },

    async getLeaderboard(limit: number = 100): Promise<Array<UserProfile & { username: string }>> {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*, username:user_id')
        .order('wins_count', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return (data || []) as any;
    }
  }
};
