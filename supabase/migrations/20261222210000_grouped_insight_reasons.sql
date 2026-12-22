CREATE OR REPLACE FUNCTION public.ai_insights_overview(p_start_date date, p_end_date date)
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
    GROUP BY intent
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
    WHERE dissatisfaction_reason IS NOT NULL GROUP BY dissatisfaction_reason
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
    'reason_count', (SELECT count(*) FROM tagged WHERE dissatisfaction_reason IS NOT NULL),
    'competitors', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.count DESC, x.label) FROM competitor_mentions x), '[]'::jsonb),
    'daily', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.date) FROM daily x), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.ai_insights_overview(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_insights_overview(date, date) TO service_role;
