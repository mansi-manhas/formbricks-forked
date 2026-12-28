-- The reconcile job reads finished bulk actions by "finishedAt" every minute.
--
-- The table ships in the same release as this index, so it is still empty and a plain build blocks nothing.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS "SurveyBulkAction_finishedAt_idx" ON "SurveyBulkAction"("finishedAt");
