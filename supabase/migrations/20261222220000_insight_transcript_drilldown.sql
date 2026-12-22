CREATE FUNCTION public.ai_insights_transcripts(
  p_start_date date, p_end_date date, p_metric text, p_values text[],
  p_offset integer, p_transcript_id bigint DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  result jsonb;
BEGIN
  IF p_metric IS NULL OR p_metric NOT IN ('topics', 'reasons', 'sentiments', 'satisfaction', 'outcomes', 'cancellation', 'followups', 'escalations')
     OR p_values IS NULL OR cardinality(p_values) = 0 OR p_offset IS NULL OR p_offset < 0
     OR (p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date) THEN
    RAISE EXCEPTION 'Invalid drill-down parameters';
  END IF;

  WITH matching AS (
    SELECT t.id, t.call_id, t.agent_name, t.call_date, t.transcript_text,
      i.intent, i.sentiment, i.summary
    FROM public.call_transcripts t
    JOIN public.call_transcript_insights i ON i.transcript_id = t.id
    WHERE t.transcript_text IS NOT NULL AND btrim(t.transcript_text) <> ''
      AND (p_start_date IS NULL OR t.call_date >= p_start_date)
      AND (p_end_date IS NULL OR t.call_date <= p_end_date)
      AND CASE p_metric
        WHEN 'topics' THEN i.intent
        WHEN 'reasons' THEN i.dissatisfaction_reason
        WHEN 'sentiments' THEN i.sentiment
        WHEN 'satisfaction' THEN COALESCE(i.satisfaction, 'not_analyzed')
        WHEN 'outcomes' THEN i.resolution_status
        WHEN 'cancellation' THEN COALESCE(i.cancellation_intent, 'not_analyzed')
        WHEN 'followups' THEN COALESCE(i.follow_up_requested, 'not_analyzed')
        WHEN 'escalations' THEN COALESCE(i.escalation_requested, 'not_analyzed')
      END = ANY(p_values)
  ), page AS (
    SELECT * FROM matching
    WHERE p_transcript_id IS NULL OR id = p_transcript_id
    ORDER BY call_date DESC NULLS LAST, id DESC
    LIMIT 25 OFFSET CASE WHEN p_transcript_id IS NULL THEN p_offset ELSE 0 END
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM matching),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', id::text, 'call_id', call_id, 'agent_name', agent_name, 'call_date', call_date,
      'intent', intent, 'sentiment', sentiment, 'summary', summary,
      'transcript_text', CASE WHEN p_transcript_id IS NOT NULL THEN transcript_text ELSE NULL END
    ) ORDER BY call_date DESC NULLS LAST, id DESC) FROM page), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.ai_insights_transcripts(date, date, text, text[], integer, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_insights_transcripts(date, date, text, text[], integer, bigint) TO service_role;
