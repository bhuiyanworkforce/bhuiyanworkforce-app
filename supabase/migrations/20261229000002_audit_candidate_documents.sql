-- Log uploads, changes and deletions of candidate documents.
-- Safe to run more than once.
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS audit_candidate_documents ON public.candidate_documents;
BEGIN;

DROP TRIGGER IF EXISTS audit_candidate_documents ON public.candidate_documents;
CREATE TRIGGER audit_candidate_documents AFTER INSERT OR UPDATE OR DELETE ON public.candidate_documents
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

COMMIT;
