-- Transcript passage vectors are separate from the legacy JSON embedding column.
SET LOCAL search_path = public, extensions;

CREATE TABLE public.call_transcript_chunks (
  transcript_id bigint NOT NULL REFERENCES public.call_transcripts(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  content text NOT NULL,
  embedding vector(768) NOT NULL,
  PRIMARY KEY (transcript_id, chunk_index)
);

ALTER TABLE public.call_transcript_chunks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.call_transcript_chunks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.call_transcript_chunks TO service_role;

CREATE FUNCTION public.invalidate_transcript_chunks()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.transcript_text IS DISTINCT FROM OLD.transcript_text THEN
    DELETE FROM public.call_transcript_chunks WHERE transcript_id = OLD.id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.invalidate_transcript_chunks() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER invalidate_transcript_chunks
AFTER UPDATE OF transcript_text ON public.call_transcripts
FOR EACH ROW EXECUTE FUNCTION public.invalidate_transcript_chunks();

CREATE FUNCTION public.replace_transcript_chunks(p_transcript_id bigint, p_source_hash text, p_chunks jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = public, extensions AS $$
DECLARE
  actual_hash text;
BEGIN
  SELECT md5(transcript_text) INTO actual_hash
  FROM public.call_transcripts WHERE id = p_transcript_id FOR UPDATE;
  IF actual_hash IS NULL OR actual_hash <> p_source_hash THEN
    RAISE EXCEPTION 'Transcript changed or was removed during indexing';
  END IF;
  IF jsonb_typeof(p_chunks) <> 'array' OR jsonb_array_length(p_chunks) = 0 THEN
    RAISE EXCEPTION 'At least one transcript passage is required';
  END IF;
  DELETE FROM public.call_transcript_chunks WHERE transcript_id = p_transcript_id;
  INSERT INTO public.call_transcript_chunks (transcript_id, chunk_index, content, embedding)
  SELECT p_transcript_id, (item.ordinality - 1)::integer,
         item.value->>'content', (item.value->'embedding')::text::vector
  FROM jsonb_array_elements(p_chunks) WITH ORDINALITY AS item(value, ordinality);
END;
$$;

CREATE FUNCTION public.match_transcript_chunks(query_embedding vector(768), match_count integer, match_threshold double precision)
RETURNS TABLE(transcript_id bigint, call_id text, agent_name text, call_date date, content text, similarity double precision)
LANGUAGE sql STABLE SET search_path = public, extensions AS $$
  SELECT t.id, t.call_id, t.agent_name, t.call_date, c.content,
         1 - (c.embedding <=> query_embedding) AS similarity
  FROM public.call_transcript_chunks c
  JOIN public.call_transcripts t ON t.id = c.transcript_id
  WHERE 1 - (c.embedding <=> query_embedding) >= match_threshold
  ORDER BY c.embedding <=> query_embedding
  LIMIT LEAST(GREATEST(match_count, 0), 20);
$$;

REVOKE ALL ON FUNCTION public.replace_transcript_chunks(bigint, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.match_transcript_chunks(vector, integer, double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_transcript_chunks(bigint, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.match_transcript_chunks(vector, integer, double precision) TO service_role;
