/*
  # Public case page

  get_public_case(case_id) is what the shareable case page (/case/<id>) reads. It returns only what a player
  is meant to see before playing:

    case       title, subtitle, description, type, difficulty, where / when, defendant, picture, requested relief
    witnesses  name, role, age, occupation, relationship, background, base statement, photo
    evidence   only items that are NOT hidden: label, title, description, type, written content, picture links

  It never returns anything private: no hidden evidence (that is found during the investigation), no AI-only
  descriptions, no knowledge scope, no case truth, no creator. Only published preset cases are available;
  players' own custom cases stay private. Callable by everyone, signed in or not.
*/

CREATE OR REPLACE FUNCTION public.get_public_case(p_case_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'case', jsonb_build_object(
      'id', c.id, 'title', c.title, 'subtitle', c.subtitle, 'description', c.description,
      'case_type', c.case_type, 'difficulty', c.difficulty, 'jurisdiction', c.jurisdiction,
      'court_type', c.court_type, 'location', c.location, 'time_period', c.time_period,
      'estimated_minutes', c.estimated_minutes, 'defendant_name', c.defendant_name,
      'image_url', c.image_url, 'versus', c.versus, 'case_category', c.case_category,
      'is_famous', COALESCE(c.is_famous, false), 'requested_relief', c.requested_relief
    ),
    'witnesses', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', w.id, 'name', w.name, 'role', w.role, 'age', w.age, 'occupation', w.occupation,
        'relationship', w.relationship, 'background', w.background,
        'base_testimony', w.base_testimony, 'photo_url', w.photo_url
      ) ORDER BY w.created_at, w.id)
      FROM public.witnesses w WHERE w.case_id = c.id
    ), '[]'::jsonb),
    'evidence', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id, 'exhibit_label', e.exhibit_label, 'title', e.title, 'description', e.description,
        'evidence_type', e.evidence_type, 'content', e.content, 'file_url', e.file_url
      ) ORDER BY e.exhibit_label NULLS LAST, e.created_at, e.id)
      FROM public.evidence e WHERE e.case_id = c.id AND e.is_hidden = false
    ), '[]'::jsonb)
  )
  FROM public.cases c
  WHERE c.id = p_case_id AND c.is_preset = true AND c.status = 'published'
$$;
REVOKE ALL ON FUNCTION public.get_public_case(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.get_public_case(uuid) TO anon, authenticated;
