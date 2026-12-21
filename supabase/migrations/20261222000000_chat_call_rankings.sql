-- Mirror the dashboard's effective call-date parsing, including legacy yearless dates.
CREATE FUNCTION public.chat_call_date(p_call_date text, p_date_range text)
RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
DECLARE
  value text := COALESCE(NULLIF(btrim(p_call_date), ''), btrim(p_date_range));
  parts text[];
  yr integer;
BEGIN
  parts := regexp_match(value, '^([0-9]{4})-([0-9]{2})-([0-9]{2})$');
  IF parts IS NOT NULL THEN
    RETURN make_date(parts[1]::integer, parts[2]::integer, parts[3]::integer);
  END IF;
  parts := regexp_match(value, '^([0-9]{1,2})[/-]([0-9]{1,2})[/-]([0-9]{2}|[0-9]{4})$');
  IF parts IS NOT NULL THEN
    yr := parts[3]::integer + CASE WHEN length(parts[3]) = 2 THEN 2000 ELSE 0 END;
    RETURN make_date(yr, parts[1]::integer, parts[2]::integer);
  END IF;
  parts := regexp_match(value, '^([0-9]{1,2})[/-]([0-9]{1,2})([[:space:]]*(-|–|—|to)[[:space:]]*[0-9]{1,2}[/-][0-9]{1,2})?$', 'i');
  IF parts IS NOT NULL THEN
    RETURN make_date(2026, parts[1]::integer, parts[2]::integer);
  END IF;
  RETURN NULL;
EXCEPTION WHEN datetime_field_overflow THEN
  RETURN NULL;
END;
$$;

CREATE FUNCTION public.chat_rank_calls(
  p_start_date date, p_end_date date, p_agent_name text, p_direction text, p_limit integer
)
RETURNS TABLE(call_date date, agent_name text, call_id text, total_score numeric,
              percentage numeric, score_rows bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date
    OR p_direction IS NULL OR p_direction NOT IN ('highest', 'lowest')
    OR p_limit IS NULL OR p_limit < 1 OR p_limit > 10
    OR (p_agent_name IS NOT NULL AND (btrim(p_agent_name) = '' OR length(p_agent_name) > 120)) THEN
    RAISE EXCEPTION 'Invalid call ranking parameters';
  END IF;
  RETURN QUERY
  WITH normalized AS (
    SELECT public.chat_call_date(s.call_date, s.date_range) AS effective_date,
      COALESCE(NULLIF(btrim(s.agent_name), ''), 'Unknown agent') AS agent,
      COALESCE(NULLIF(btrim(s.call_id), ''), 'Unknown call') AS call,
      COALESCE(NULLIF(btrim(s.category), ''), 'Other') AS category,
      COALESCE(s.score, 0) AS score
    FROM public.call_scores s
    WHERE s.dashboard_hidden = false
      AND (p_agent_name IS NULL OR lower(btrim(s.agent_name)) = lower(btrim(p_agent_name)))
  ), filtered AS (
    SELECT n.*, lower(regexp_replace(n.call, '[[:space:]]*\((Care|Sales)\)[[:space:]]*$', '', 'i')) AS base_call
    FROM normalized n WHERE n.effective_date BETWEEN p_start_date AND p_end_date
  ), preferred AS (
    SELECT f.*, min(lower(f.call)) FILTER (WHERE f.call !~* '\((Care|Sales)\)[[:space:]]*$')
      OVER (PARTITION BY f.effective_date, lower(f.agent), f.base_call, f.category) AS plain_call,
      min(lower(f.call)) OVER (PARTITION BY f.effective_date, lower(f.agent), f.base_call, f.category) AS first_call
    FROM filtered f
  ), calls AS (
    SELECT p.effective_date, min(p.agent) AS agent, p.base_call,
      sum(p.score) AS total, count(*) AS row_count
    FROM preferred p
    WHERE lower(p.call) = COALESCE(p.plain_call, p.first_call)
    GROUP BY p.effective_date, lower(p.agent), p.base_call
    HAVING count(*) > 5
  )
  SELECT c.effective_date, c.agent, c.base_call, c.total,
    c.total * 100 / 180, c.row_count
  FROM calls c
  ORDER BY CASE WHEN p_direction = 'highest' THEN c.total END DESC,
    CASE WHEN p_direction = 'lowest' THEN c.total END ASC,
    c.effective_date, lower(c.agent), c.base_call
  LIMIT p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_call_date(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_rank_calls(date, date, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_rank_calls(date, date, text, text, integer) TO service_role;
