// TEMPORARY: makes the listening-test clips for choosing the bailiff and judge voices (see public/voice-test.html).
// It only ever produces one fixed set of sample sentences. Each clip is made once and kept, so calling it again costs
// nothing. Delete this function once the voices are chosen.
//
// Secret needed:  GOOGLE_TTS_API_KEY  (Cloud Text-to-Speech API only)

import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

interface Line { label: string; whole: string; pieces: string[]; }
interface Group { id: string; title: string; lang: string; voice: string; lines: Line[]; }

const voiceName = (lang: string, name: string) => `${lang}-Chirp3-HD-${name}`;

// Bailiff candidates: the one voice that reads the whole pre-trial. Name slots are the middle piece.
const bailiffLines = (): Line[] => [
  { label: "Court opens (judge's name slotted in)",
    whole: "All rise. Court is now in session. The Honorable Justice Rebecca Martinez presiding.",
    pieces: ["All rise. Court is now in session. The Honorable", "Justice Rebecca Martinez,", "presiding."] },
  { label: "Case announced (case title slotted in, at the end)",
    whole: "The court will now hear the case of Dating App Catfish.",
    pieces: ["The court will now hear the case of", "Dating App Catfish."] },
  { label: "Defense appears (name in the middle)",
    whole: "Appearing for the defense: Grace Okafor, representing the defendant.",
    pieces: ["Appearing for the defense:", "Grace Okafor,", "representing the defendant."] },
];

// Judge candidates: the name starts the sentence.
const judgeLines = (): Line[] => [
  { label: "Instruction (counsel's name slotted in at the start)",
    whole: "Grace Okafor, you may proceed with your opening statement.",
    pieces: ["Grace Okafor,", "you may proceed with your opening statement."] },
  { label: "A fixed line (no name, recorded whole)",
    whole: "Defense, you may call your first witness.", pieces: [] },
];

const GROUPS: Group[] = [
  ...["Orus", "Alnilam", "Kore"].map((n) => ({ id: `bailiff-${n}`, title: `Bailiff candidate: ${n}`, lang: "en-US", voice: voiceName("en-US", n), lines: bailiffLines() })),
  ...["Charon", "Rasalgethi", "Vindemiatrix", "Sulafat"].map((n) => ({ id: `judge-${n}`, title: `Judge candidate: ${n}`, lang: "en-US", voice: voiceName("en-US", n), lines: judgeLines() })),
  { id: "es-judge", title: "Spanish judge (Charon)", lang: "es-ES", voice: voiceName("es-ES", "Charon"), lines: [
    { label: "Instrucción", whole: "Grace Okafor, puede proceder con su alegato de apertura.", pieces: ["Grace Okafor,", "puede proceder con su alegato de apertura."] }] },
  { id: "it-judge", title: "Italian judge (Charon)", lang: "it-IT", voice: voiceName("it-IT", "Charon"), lines: [
    { label: "Istruzione", whole: "Grace Okafor, può procedere con la sua esposizione introduttiva.", pieces: ["Grace Okafor,", "può procedere con la sua esposizione introduttiva."] }] },
  { id: "es-bailiff", title: "Spanish bailiff (Orus), English case title read by a Spanish voice", lang: "es-ES", voice: voiceName("es-ES", "Orus"), lines: [
    { label: "Caso anunciado", whole: "El tribunal conocerá ahora el caso Dating App Catfish.", pieces: ["El tribunal conocerá ahora el caso", "Dating App Catfish."] }] },
];

async function sha(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const BUCKET = "voice";

// Google's reason for a refusal, in plain words, so a setup problem (API not enabled, key restricted, no billing) can be fixed.
function explain(status: number, e: any): string {
  const detail = (e?.details ?? []).find((d: any) => d?.reason);
  const meta = (e?.details ?? []).find((d: any) => d?.metadata)?.metadata ?? {};
  return [`HTTP ${status}`, e?.status, detail?.reason, e?.message, meta.service ? `service: ${meta.service}` : "", meta.activationUrl ? `enable it here: ${meta.activationUrl}` : "", meta.consumer ? `project: ${meta.consumer}` : ""]
    .filter(Boolean).join(" | ").slice(0, 600);
}

// A key or setup problem would fail every clip the same way: stop after the first one instead of repeating it.
let fatal: string | null = null;

async function clip(admin: ReturnType<typeof createClient>, key: string, lang: string, voice: string, text: string): Promise<{ url?: string; error?: string }> {
  if (fatal) return { error: "skipped" };
  const path = `samples/${lang}/${voice}/${await sha(text)}.mp3`;
  const url = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
  try {
    const head = await fetch(url, { method: "HEAD" });
    if (head.ok) return { url };
    const res = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: lang, name: voice },
        audioConfig: { audioEncoding: "MP3", sampleRateHertz: 24000 },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json();
    if (!res.ok || !data?.audioContent) {
      const why = explain(res.status, data?.error);
      if ([400, 401, 403, 429].includes(res.status) && !/voice|language/i.test(String(data?.error?.message ?? ""))) fatal = why;
      return { error: `${voice}: ${why}` };
    }
    const { error } = await admin.storage.from(BUCKET).upload(path, b64ToBytes(data.audioContent), { contentType: "audio/mpeg", upsert: true });
    if (error) return { error: `storage: ${error.message}` };
    return { url };
  } catch (err) {
    return { error: `${voice}: ${err instanceof Error ? err.message : "failed"}`.slice(0, 200) };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const key = Deno.env.get("GOOGLE_TTS_API_KEY");
  if (!key) return json({ error: "GOOGLE_TTS_API_KEY is not set as a Supabase secret." }, 500);
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) return json({ error: "Service key missing" }, 500);
  const admin = createClient(SUPABASE_URL, serviceKey);

  const errors: string[] = [];
  const groups = [];
  for (const g of GROUPS) {
    const lines = await Promise.all(g.lines.map(async (l) => {
      const [whole, ...pieces] = await Promise.all([l.whole, ...l.pieces].map((t) => clip(admin, key, g.lang, g.voice, t)));
      for (const r of [whole, ...pieces]) if (r.error) errors.push(r.error);
      return { label: l.label, whole: whole.url ?? null, pieces: pieces.map((p) => p.url ?? null) };
    }));
    groups.push({ id: g.id, title: g.title, lines });
  }
  if (fatal) return json({ error: `Google refused the request. ${fatal}` }, 502);
  return json({ groups, errors: [...new Set(errors)].filter((e) => !e.endsWith("skipped")) });
});
