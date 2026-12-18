// Guests get ONE free game (one started trial), then need an account. A guest account is just a browser session:
// clearing the browser loses it, and it can't be used for payments or restored on another phone. The server is the
// authority (start_trial counts games by guest account AND by device id, see deviceId.ts); this file mirrors that in
// the browser so the "create an account" screen can appear early, before a guest spends time on a second case.
// Their guest progress is kept when they sign up (see upgradeGuest in AuthContext).
import { supabase } from './supabase';
import { getDeviceId } from './deviceId';

export const GUEST_GAME_LIMIT = 1;

const KEY = 'cq:guestSessions';
const LEGACY_KEY = 'cq:guestGames'; // an older version stored just a number

/** Ids of the games (sessions) a guest has used on this browser, across every guest account made here. */
function read(): string[] {
  const ids: string[] = [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    if (Array.isArray(parsed)) for (const v of parsed) if (typeof v === 'string' && v) ids.push(v);
    const legacy = Math.floor(Number(window.localStorage.getItem(LEGACY_KEY)));
    for (let i = 0; Number.isFinite(legacy) && i < legacy; i++) if (!ids.includes(`legacy-${i}`)) ids.push(`legacy-${i}`);
  } catch {
    /* storage blocked: the server still counts */
  }
  return ids;
}

function write(ids: string[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* storage blocked: the server still counts */
  }
}

/** Games a guest has used on this browser. */
export function guestGamesOnDevice(): number {
  return read().length;
}

/** Remember that this game (session) used a guest's free game. Calling it again for the same game does nothing. */
export function recordGuestGame(sessionId: string): void {
  const ids = read();
  if (!ids.includes(sessionId)) write([...ids, sessionId]);
}

/**
 * True when this is a guest who has used up their free game(s). Real accounts and admins are never blocked.
 * Pass the session id when it is the game being continued: a guest's own free game is never blocked.
 */
export function guestNeedsAccount(
  user: { is_anonymous?: boolean } | null | undefined,
  profile: { is_admin?: boolean } | null | undefined,
  sessionId?: string | null
): boolean {
  if (!user?.is_anonymous || profile?.is_admin) return false;
  const ids = read();
  if (sessionId && ids.includes(sessionId)) return false;
  return ids.length >= GUEST_GAME_LIMIT;
}

/**
 * Asks the server which games this guest (account or device) has used and remembers them here, so a guest who
 * comes back on a new guest account, or after clearing part of their storage, sees the wall straight away.
 * Quiet on any failure: the server still refuses the second game.
 */
export async function syncGuestStatus(): Promise<void> {
  try {
    const device = await getDeviceId();
    const { data, error } = await (supabase as any).rpc('my_guest_status', { p_device: device });
    if (error || !data || data.guest !== true || !Array.isArray(data.session_ids)) return;
    const ids = read();
    const merged = [...ids];
    for (const id of data.session_ids) if (typeof id === 'string' && !merged.includes(id)) merged.push(id);
    if (merged.length !== ids.length) write(merged);
  } catch {
    /* offline or not signed in */
  }
}
