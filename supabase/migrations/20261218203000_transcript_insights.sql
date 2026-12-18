CREATE TABLE public.call_transcript_insights (
  transcript_id bigint PRIMARY KEY REFERENCES public.call_transcripts(id) ON DELETE CASCADE,
  source_hash text NOT NULL,
  prompt_version text NOT NULL,
  model text NOT NULL,
  intent text NOT NULL CHECK (length(btrim(intent)) BETWEEN 1 AND 120),
  sentiment text NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative', 'mixed', 'unknown')),
  resolution_status text NOT NULL CHECK (resolution_status IN ('resolved', 'unresolved', 'unknown')),
  product text CHECK (product IS NULL OR length(btrim(product)) BETWEEN 1 AND 120),
  escalation_reason text CHECK (escalation_reason IS NULL OR length(btrim(escalation_reason)) BETWEEN 1 AND 200),
  summary text[] NOT NULL CHECK (cardinality(summary) = 3),
  review_status text NOT NULL DEFAULT 'suggested' CHECK (review_status IN ('suggested', 'reviewed')),
  generated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.call_transcript_insights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.call_transcript_insights FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.call_transcript_insights TO service_role;

CREATE FUNCTION public.invalidate_transcript_insights()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.transcript_text IS DISTINCT FROM OLD.transcript_text THEN
    DELETE FROM public.call_transcript_insights WHERE transcript_id = OLD.id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.invalidate_transcript_insights() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER invalidate_transcript_insights
AFTER UPDATE OF transcript_text ON public.call_transcripts
FOR EACH ROW EXECUTE FUNCTION public.invalidate_transcript_insights();

CREATE FUNCTION public.save_transcript_insight(
  p_transcript_id bigint, p_source_hash text, p_prompt_version text, p_model text,
  p_intent text, p_sentiment text, p_resolution_status text, p_product text,
  p_escalation_reason text, p_summary text[]
)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  actual_hash text;
BEGIN
  SELECT md5(transcript_text) INTO actual_hash
  FROM public.call_transcripts WHERE id = p_transcript_id FOR UPDATE;
  IF actual_hash IS NULL OR actual_hash <> p_source_hash THEN
    RAISE EXCEPTION 'Transcript changed or was removed during analysis';
  END IF;
  INSERT INTO public.call_transcript_insights (
    transcript_id, source_hash, prompt_version, model, intent, sentiment,
    resolution_status, product, escalation_reason, summary
  ) VALUES (
    p_transcript_id, p_source_hash, p_prompt_version, p_model, p_intent, p_sentiment,
    p_resolution_status, p_product, p_escalation_reason, p_summary
  )
  ON CONFLICT (transcript_id) DO NOTHING;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transcript already has an analysis';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.save_transcript_insight(bigint, text, text, text, text, text, text, text, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_transcript_insight(bigint, text, text, text, text, text, text, text, text, text[]) TO service_role;
