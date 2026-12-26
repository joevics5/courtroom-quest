/*
  # Translations of trial lines, for a two-player game where each player picked a different language

  A trial line (a question, a witness answer, a ruling...) is saved once, in the language of the screen that wrote
  it. When the two players use different languages, the author's screen also saves a translation of the line in
  the other player's language here, and each screen shows the version in its own language. The table is
  insert-only (like trial_events), so a line is never rewritten: the first translation saved for a line and
  language is the one everybody sees.
*/

CREATE TABLE IF NOT EXISTS public.trial_event_translations (
  event_id uuid NOT NULL REFERENCES public.trial_events(id) ON DELETE CASCADE,
  lang text NOT NULL CHECK (lang ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 8000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, lang)
);

ALTER TABLE public.trial_event_translations ENABLE ROW LEVEL SECURITY;

-- The two players of the game read and add translations; spectators of a shared game can read them.
CREATE POLICY trial_event_translations_select ON public.trial_event_translations
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.trial_events e JOIN public.case_sessions s ON s.id = e.session_id
    WHERE e.id = trial_event_translations.event_id
      AND (s.user_id = auth.uid() OR s.opposing_counsel_user_id = auth.uid() OR s.is_shared = true OR s.allow_spectators = true)
  ));

CREATE POLICY trial_event_translations_insert ON public.trial_event_translations
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.trial_events e JOIN public.case_sessions s ON s.id = e.session_id
    WHERE e.id = trial_event_translations.event_id
      AND (s.user_id = auth.uid() OR s.opposing_counsel_user_id = auth.uid())
  ));

REVOKE ALL ON public.trial_event_translations FROM anon, authenticated;
GRANT SELECT, INSERT ON public.trial_event_translations TO authenticated;
