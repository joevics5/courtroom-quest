/*
  # Record how much of each AI call's input came from the prompt cache

  Gemini serves repeated prompt prefixes from a cache at about 10% of the normal input price, but only when the
  repeated part is identical and large enough (1,024+ tokens on the models we use). cached_tokens (Gemini's
  cachedContentTokenCount) lets us measure the real hit rate before reshaping any prompts. Applied to the live
  database as ai_usage_log_cached_tokens.
*/
ALTER TABLE public.ai_usage_log ADD COLUMN IF NOT EXISTS cached_tokens integer NOT NULL DEFAULT 0;
