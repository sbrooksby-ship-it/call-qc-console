ALTER TABLE public.call_transcript_insights
  ADD COLUMN satisfaction text CHECK (satisfaction IN ('very_satisfied', 'satisfied', 'neutral', 'dissatisfied', 'very_dissatisfied', 'unknown')),
  ADD COLUMN cancellation_intent text CHECK (cancellation_intent IN ('expressed', 'not_expressed', 'unknown')),
  ADD COLUMN dissatisfaction_reason text CHECK (dissatisfaction_reason IS NULL OR length(btrim(dissatisfaction_reason)) BETWEEN 1 AND 200),
  ADD COLUMN competitors text[],
  ADD COLUMN follow_up_requested text CHECK (follow_up_requested IN ('yes', 'no', 'unknown')),
  ADD COLUMN escalation_requested text CHECK (escalation_requested IN ('yes', 'no', 'unknown'));

CREATE FUNCTION public.save_transcript_insight_v2(
  p_transcript_id bigint, p_source_hash text, p_prompt_version text, p_model text,
  p_intent text, p_sentiment text, p_resolution_status text, p_product text,
  p_escalation_reason text, p_summary text[], p_extra jsonb
)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  competitor_names text[];
BEGIN
  IF p_extra IS NULL OR jsonb_typeof(p_extra) <> 'object'
     OR p_extra->>'satisfaction' IS NULL OR p_extra->>'cancellation_intent' IS NULL
     OR p_extra->>'follow_up_requested' IS NULL OR p_extra->>'escalation_requested' IS NULL
     OR jsonb_typeof(p_extra->'competitors') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_extra->'competitors') > 5 THEN
    RAISE EXCEPTION 'Invalid expanded insight';
  END IF;
  SELECT array_agg(item.value) INTO competitor_names
  FROM jsonb_array_elements_text(p_extra->'competitors') AS item(value);
  IF EXISTS (SELECT 1 FROM unnest(competitor_names) name WHERE length(btrim(name)) NOT BETWEEN 1 AND 120) THEN
    RAISE EXCEPTION 'Invalid competitor name';
  END IF;
  PERFORM public.save_transcript_insight(p_transcript_id, p_source_hash, p_prompt_version, p_model,
    p_intent, p_sentiment, p_resolution_status, p_product, p_escalation_reason, p_summary);
  UPDATE public.call_transcript_insights SET
    satisfaction = p_extra->>'satisfaction',
    cancellation_intent = p_extra->>'cancellation_intent',
    dissatisfaction_reason = p_extra->>'dissatisfaction_reason',
    competitors = COALESCE(competitor_names, ARRAY[]::text[]),
    follow_up_requested = p_extra->>'follow_up_requested',
    escalation_requested = p_extra->>'escalation_requested'
  WHERE transcript_id = p_transcript_id;
END;
$$;

CREATE FUNCTION public.ai_insights_overview(p_start_date date, p_end_date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  result jsonb;
BEGIN
  IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date THEN
    RAISE EXCEPTION 'Invalid date range';
  END IF;
  WITH eligible AS (
    SELECT t.id, t.call_date
    FROM public.call_transcripts t
    WHERE t.transcript_text IS NOT NULL AND btrim(t.transcript_text) <> ''
      AND (p_start_date IS NULL OR t.call_date >= p_start_date)
      AND (p_end_date IS NULL OR t.call_date <= p_end_date)
  ), tagged AS (
    SELECT e.call_date, i.intent, i.sentiment, i.resolution_status, i.satisfaction,
      i.cancellation_intent, i.follow_up_requested, i.escalation_requested,
      i.dissatisfaction_reason, i.competitors, i.review_status
    FROM eligible e JOIN public.call_transcript_insights i ON i.transcript_id = e.id
  ), top_topics AS (
    SELECT intent AS label, count(*) AS count FROM tagged
    GROUP BY intent ORDER BY count(*) DESC, intent LIMIT 15
  ), sentiments AS (
    SELECT sentiment AS label, count(*) AS count FROM tagged GROUP BY sentiment
  ), outcomes AS (
    SELECT resolution_status AS label, count(*) AS count FROM tagged GROUP BY resolution_status
  ), satisfaction AS (
    SELECT COALESCE(satisfaction, 'not_analyzed') AS label, count(*) AS count FROM tagged GROUP BY satisfaction
  ), cancellation AS (
    SELECT COALESCE(cancellation_intent, 'not_analyzed') AS label, count(*) AS count FROM tagged GROUP BY cancellation_intent
  ), followups AS (
    SELECT COALESCE(follow_up_requested, 'not_analyzed') AS label, count(*) AS count FROM tagged GROUP BY follow_up_requested
  ), escalations AS (
    SELECT COALESCE(escalation_requested, 'not_analyzed') AS label, count(*) AS count FROM tagged GROUP BY escalation_requested
  ), reasons AS (
    SELECT dissatisfaction_reason AS label, count(*) AS count FROM tagged
    WHERE dissatisfaction_reason IS NOT NULL GROUP BY dissatisfaction_reason ORDER BY count(*) DESC, dissatisfaction_reason LIMIT 15
  ), competitor_mentions AS (
    SELECT competitor AS label, count(DISTINCT tagged_row) AS count
    FROM (SELECT row_number() OVER () AS tagged_row, competitors FROM tagged) t
    CROSS JOIN LATERAL unnest(t.competitors) AS competitor
    GROUP BY competitor ORDER BY count(DISTINCT tagged_row) DESC, competitor LIMIT 15
  ), daily AS (
    SELECT call_date AS date, count(*) AS count FROM tagged WHERE call_date IS NOT NULL
    GROUP BY call_date ORDER BY call_date
  )
  SELECT jsonb_build_object(
    'eligible', (SELECT count(*) FROM eligible),
    'tagged', (SELECT count(*) FROM tagged),
    'undated', (SELECT count(*) FROM eligible WHERE call_date IS NULL),
    'suggested', (SELECT count(*) FROM tagged WHERE review_status = 'suggested'),
    'topics', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.count DESC, x.label) FROM top_topics x), '[]'::jsonb),
    'sentiments', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.label) FROM sentiments x), '[]'::jsonb),
    'outcomes', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.label) FROM outcomes x), '[]'::jsonb),
    'satisfaction', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.label) FROM satisfaction x), '[]'::jsonb),
    'cancellation', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.label) FROM cancellation x), '[]'::jsonb),
    'followups', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.label) FROM followups x), '[]'::jsonb),
    'escalations', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.label) FROM escalations x), '[]'::jsonb),
    'reasons', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.count DESC, x.label) FROM reasons x), '[]'::jsonb),
    'competitors', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.count DESC, x.label) FROM competitor_mentions x), '[]'::jsonb),
    'daily', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.date) FROM daily x), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.save_transcript_insight_v2(bigint, text, text, text, text, text, text, text, text, text[], jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_insights_overview(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_transcript_insight_v2(bigint, text, text, text, text, text, text, text, text, text[], jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_insights_overview(date, date) TO service_role;
