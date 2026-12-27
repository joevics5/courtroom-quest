/*
  # Case translations: only what players read

  One row per case and language, holding the translated text a player sees: the case title, subtitle, description
  and requested relief; each witness's role, background, written testimony, occupation and relationship; each
  evidence item's label, title, description, content, file data and tags. Names, the AI-only data (secrets,
  knowledge, personality, image descriptions) and everything else stay in English in their own tables.

  data = {
    "case":      { "title", "subtitle", "description", "requested_relief" },
    "witnesses": { "<witness id>": { "role", "background", "base_testimony", "occupation", "relationship" } },
    "evidence":  { "<evidence id>": { "exhibit_label", "title", "description", "content", "file_data", "tags" } }
  }

  source_hash is the hash of the English text the translation was made from (case_visible_hash). When the English is
  edited the hash changes and the admin screen shows the translation as out of date.
  A player can read a translation exactly when they can read the case itself.
*/

CREATE TABLE IF NOT EXISTS public.case_translations (
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  lang text NOT NULL CHECK (lang ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$' AND lang <> 'en'),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  source_hash text NOT NULL,
  reviewed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id, lang)
);

ALTER TABLE public.case_translations ENABLE ROW LEVEL SECURITY;

CREATE POLICY case_translations_select ON public.case_translations
  FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.cases c WHERE c.id = case_translations.case_id));

CREATE POLICY case_translations_admin_insert ON public.case_translations
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY case_translations_admin_update ON public.case_translations
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY case_translations_admin_delete ON public.case_translations
  FOR DELETE TO authenticated USING (public.is_admin());

REVOKE ALL ON public.case_translations FROM anon, authenticated;
GRANT SELECT ON public.case_translations TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.case_translations TO authenticated;

CREATE OR REPLACE FUNCTION public.touch_case_translation()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$$;
REVOKE ALL ON FUNCTION public.touch_case_translation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER touch_case_translation BEFORE UPDATE ON public.case_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_case_translation();

-- A fingerprint of the English text players read. Same text -> same hash; any edit changes it.
CREATE OR REPLACE FUNCTION public.case_visible_hash(p_case uuid)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT md5(
    coalesce((SELECT concat_ws('|', c.title, c.subtitle, c.description, c.requested_relief::text) FROM public.cases c WHERE c.id = p_case), '') || '#' ||
    coalesce((SELECT string_agg(concat_ws('|', w.id, w.role, w.background, w.base_testimony, w.occupation, w.relationship), '~' ORDER BY w.id) FROM public.witnesses w WHERE w.case_id = p_case), '') || '#' ||
    coalesce((SELECT string_agg(concat_ws('|', e.id, e.exhibit_label, e.title, e.description, e.content, e.file_data, array_to_string(e.tags, ',')), '~' ORDER BY e.id) FROM public.evidence e WHERE e.case_id = p_case), '')
  )
$$;
REVOKE ALL ON FUNCTION public.case_visible_hash(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.case_visible_hash(uuid) TO authenticated;
