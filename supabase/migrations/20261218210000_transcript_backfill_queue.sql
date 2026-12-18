CREATE FUNCTION public.next_transcript_backfill(p_mode text)
RETURNS TABLE(transcript_id bigint, transcript_text text, source_hash text)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  IF p_mode NOT IN ('insights', 'embeddings') OR p_mode IS NULL THEN
    RAISE EXCEPTION 'Invalid transcript backfill mode';
  END IF;
  RETURN QUERY
  SELECT t.id, t.transcript_text, md5(t.transcript_text)
  FROM public.call_transcripts t
  WHERE t.transcript_text IS NOT NULL AND btrim(t.transcript_text) <> ''
    AND (
      (p_mode = 'insights' AND NOT EXISTS (
        SELECT 1 FROM public.call_transcript_insights i WHERE i.transcript_id = t.id
      ))
      OR
      (p_mode = 'embeddings' AND NOT EXISTS (
        SELECT 1 FROM public.call_transcript_chunks c WHERE c.transcript_id = t.id
      ))
    )
  ORDER BY t.id
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.next_transcript_backfill(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_transcript_backfill(text) TO service_role;
