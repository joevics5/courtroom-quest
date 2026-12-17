/*
  # Stop publishing each case's secret truth

  cases.truth_state held the real story behind each preset case (actualEvents, hiddenFacts, keyEvidence,
  hidden_implications). The table is readable by everyone, so anyone with the public key could read the answer to
  any case. The game never uses those keys: the only thing it reads from truth_state is defendant_name, as a
  fallback.

    case_truth_archive   the removed text, kept for admins (no player or visitor access at all)
    cases.truth_state    now holds at most {"defendant_name": ...}
    cases_strip_truth    a trigger that does the same to every future insert / update, archiving what it removes,
                         so old seed scripts or tools can't publish the truth again

  Evidence and witness AI-only text (ai_description, knowledge_scope) and hidden evidence are NOT touched here:
  the game builds its AI prompts in the browser and still needs them. See docs/security-case-data.md.
*/

CREATE TABLE IF NOT EXISTS public.case_truth_archive (
  -- No foreign key on purpose: the trigger archives during an INSERT, before the case row exists.
  case_id uuid PRIMARY KEY,
  truth jsonb NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.case_truth_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.case_truth_archive FROM anon, authenticated;
CREATE POLICY "Admins read case_truth_archive" ON public.case_truth_archive
  FOR SELECT TO authenticated USING (public.is_admin());
GRANT SELECT ON public.case_truth_archive TO authenticated;

-- Keep only the defendant's name, archive the rest.
CREATE OR REPLACE FUNCTION public._public_truth_state(p jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN jsonb_typeof(p) = 'object' AND p ? 'defendant_name' THEN jsonb_build_object('defendant_name', p->'defendant_name')
    ELSE '{}'::jsonb
  END
$$;

-- 1. Archive and clean what is already there.
INSERT INTO public.case_truth_archive (case_id, truth)
SELECT id, truth_state FROM public.cases
WHERE jsonb_typeof(truth_state) = 'object' AND truth_state <> public._public_truth_state(truth_state)
ON CONFLICT (case_id) DO NOTHING;

-- (the trigger below is not installed yet, so this update is not archived twice)
UPDATE public.cases SET truth_state = public._public_truth_state(truth_state)
WHERE jsonb_typeof(truth_state) = 'object' AND truth_state <> public._public_truth_state(truth_state);

-- 2. Keep it clean.
CREATE OR REPLACE FUNCTION public.cases_strip_truth()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF jsonb_typeof(NEW.truth_state) = 'object' AND NEW.truth_state <> public._public_truth_state(NEW.truth_state) THEN
    INSERT INTO public.case_truth_archive (case_id, truth) VALUES (NEW.id, NEW.truth_state)
    ON CONFLICT (case_id) DO UPDATE SET truth = EXCLUDED.truth, archived_at = now();
    NEW.truth_state := public._public_truth_state(NEW.truth_state);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS cases_strip_truth ON public.cases;
CREATE TRIGGER cases_strip_truth
  BEFORE INSERT OR UPDATE OF truth_state ON public.cases
  FOR EACH ROW EXECUTE FUNCTION public.cases_strip_truth();
