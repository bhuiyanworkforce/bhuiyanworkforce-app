-- Adds an "Other" job category. The exact job is kept in candidates.specific_role.
-- Safe to run more than once.
-- Rollback:
--   UPDATE public.candidates SET job_category_id = NULL
--     WHERE job_category_id IN (SELECT id FROM public.job_categories WHERE name = 'Other');
--   DELETE FROM public.job_categories WHERE name = 'Other';

INSERT INTO public.job_categories (name, icon, color, sort_order)
SELECT 'Other', '🧩', 'bg-gray-500/15 text-gray-400', 999
WHERE NOT EXISTS (SELECT 1 FROM public.job_categories WHERE lower(trim(name)) IN ('other', 'others'));

-- Website sign-ups who already chose "Other" and have no category yet.
UPDATE public.candidates
SET job_category_id = (
  SELECT id FROM public.job_categories WHERE lower(trim(name)) IN ('other', 'others') ORDER BY sort_order LIMIT 1
)
WHERE job_category_id IS NULL AND lower(trim(trade_category)) IN ('other', 'others');
