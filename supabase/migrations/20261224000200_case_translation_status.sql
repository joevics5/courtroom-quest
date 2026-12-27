-- For the admin Translations screen: one row per published preset case, saying whether it has a translation in a
-- language, whether a person reviewed it, and whether the English changed since (out of date).
CREATE OR REPLACE FUNCTION public.case_translation_status(p_lang text)
RETURNS TABLE (case_id uuid, title text, difficulty text, has_translation boolean, reviewed boolean, stale boolean)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT c.id, c.title, c.difficulty::text,
         t.case_id IS NOT NULL,
         coalesce(t.reviewed, false),
         (t.case_id IS NOT NULL AND t.source_hash <> public.case_visible_hash(c.id))
  FROM public.cases c
  LEFT JOIN public.case_translations t ON t.case_id = c.id AND t.lang = p_lang
  WHERE public.is_admin() AND c.is_preset AND c.status <> 'draft'
  ORDER BY c.created_at
$$;
REVOKE ALL ON FUNCTION public.case_translation_status(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.case_translation_status(text) TO authenticated;
