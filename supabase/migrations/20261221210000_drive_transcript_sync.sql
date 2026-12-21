CREATE TABLE public.drive_transcript_files (
  drive_file_id text PRIMARY KEY,
  drive_version text NOT NULL,
  filename text NOT NULL,
  call_id text,
  status text NOT NULL CHECK (status IN ('imported', 'matched', 'conflict', 'invalid')),
  detail text,
  checked_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.drive_transcript_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.drive_transcript_files FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.drive_transcript_files TO service_role;

CREATE FUNCTION public.import_drive_transcript(
  p_drive_file_id text, p_drive_version text, p_filename text, p_call_id text,
  p_call_date date, p_transcript_text text, p_file_size_bytes integer
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  existing_text text;
  previous_call_id text;
  inserted_count integer;
  result text;
  result_detail text;
BEGIN
  IF p_drive_file_id IS NULL OR p_drive_file_id = ''
     OR p_drive_version IS NULL OR p_drive_version = ''
     OR p_filename IS NULL OR p_filename = ''
     OR p_call_id IS NULL OR p_call_id = ''
     OR p_transcript_text IS NULL OR btrim(p_transcript_text) = ''
     OR p_file_size_bytes IS NULL OR p_file_size_bytes < 0 THEN
    RAISE EXCEPTION 'Invalid Drive transcript';
  END IF;

  SELECT call_id INTO previous_call_id FROM public.drive_transcript_files
  WHERE drive_file_id = p_drive_file_id FOR UPDATE;
  IF previous_call_id IS NULL THEN
    SELECT call_id INTO previous_call_id FROM public.call_transcripts
    WHERE drive_file_id = p_drive_file_id AND call_id <> p_call_id LIMIT 1;
  END IF;

  IF previous_call_id IS NOT NULL AND previous_call_id <> p_call_id THEN
    result := 'conflict';
    result_detail := 'Drive file was previously associated with a different call ID.';
  ELSE
    INSERT INTO public.call_transcripts
      (call_id, transcript_text, drive_file_id, filename, call_date, file_size_bytes)
    VALUES
      (p_call_id, p_transcript_text, p_drive_file_id, p_filename, p_call_date, p_file_size_bytes)
    ON CONFLICT (call_id) DO NOTHING;
    GET DIAGNOSTICS inserted_count = ROW_COUNT;

    SELECT transcript_text INTO STRICT existing_text
    FROM public.call_transcripts WHERE call_id = p_call_id FOR UPDATE;

    result := CASE
      WHEN inserted_count = 1 THEN 'imported'
      WHEN existing_text = p_transcript_text THEN 'matched'
      ELSE 'conflict'
    END;
    IF result = 'conflict' THEN
      result_detail := 'Call ID exists with different transcript text.';
    END IF;
    previous_call_id := p_call_id;
  END IF;

  INSERT INTO public.drive_transcript_files
    (drive_file_id, drive_version, filename, call_id, status, detail, checked_at)
  VALUES (p_drive_file_id, p_drive_version, p_filename, previous_call_id, result, result_detail, now())
  ON CONFLICT (drive_file_id) DO UPDATE SET
    drive_version = EXCLUDED.drive_version, filename = EXCLUDED.filename,
    call_id = EXCLUDED.call_id, status = EXCLUDED.status, detail = EXCLUDED.detail, checked_at = now();
  RETURN result;
END;
$$;

CREATE FUNCTION public.record_invalid_drive_transcript(
  p_drive_file_id text, p_drive_version text, p_filename text, p_detail text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_drive_file_id IS NULL OR p_drive_file_id = ''
     OR p_drive_version IS NULL OR p_drive_version = ''
     OR p_filename IS NULL OR p_filename = ''
     OR p_detail IS NULL OR p_detail = '' THEN
    RAISE EXCEPTION 'Invalid Drive file metadata';
  END IF;
  INSERT INTO public.drive_transcript_files
    (drive_file_id, drive_version, filename, status, detail, checked_at)
  VALUES (p_drive_file_id, p_drive_version, p_filename, 'invalid', p_detail, now())
  ON CONFLICT (drive_file_id) DO UPDATE SET
    drive_version = EXCLUDED.drive_version, filename = EXCLUDED.filename,
    status = EXCLUDED.status, detail = EXCLUDED.detail, checked_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.import_drive_transcript(text, text, text, text, date, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.import_drive_transcript(text, text, text, text, date, text, integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.record_invalid_drive_transcript(text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_invalid_drive_transcript(text, text, text, text)
  TO service_role;
