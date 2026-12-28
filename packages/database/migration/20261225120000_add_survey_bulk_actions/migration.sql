-- Bulk survey actions: one row per action started from the Survey list, and one per selected survey.
-- Additive only: three new enums and two new, empty tables. The previous release never reads or writes
-- them, so a rolling upgrade is safe.
--
-- One transaction for the whole file, which also makes it rerunnable. Every type, table and constraint is
-- created guarded, so the file converges on a database built with `db:push`.
--
-- `lock_timeout` is SET LOCAL so it expires with the transaction. The foreign keys lock "Workspace" and
-- "User", both live tables; failing fast beats queueing behind a long-running query.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- CreateEnum
DO $$
BEGIN
  CREATE TYPE "SurveyBulkActionKind" AS ENUM ('pause', 'close', 'archive', 'delete', 'export');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$
BEGIN
  CREATE TYPE "SurveyBulkActionStatus" AS ENUM ('queued', 'running', 'completed', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$
BEGIN
  CREATE TYPE "SurveyBulkActionOutcome" AS ENUM ('pending', 'running', 'succeeded', 'skipped', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "SurveyBulkAction" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "requestedById" TEXT,
    "action" "SurveyBulkActionKind" NOT NULL,
    "exportFormat" TEXT,
    "status" "SurveyBulkActionStatus" NOT NULL DEFAULT 'queued',
    "totalCount" INTEGER NOT NULL,
    "dispatchCount" INTEGER NOT NULL DEFAULT 0,
    "heartbeatAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "storageKey" TEXT,
    "expiresAt" TIMESTAMP(3),
    "seenAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),

    CONSTRAINT "SurveyBulkAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SurveyBulkActionItem" (
    "id" TEXT NOT NULL,
    "bulkActionId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "surveyName" TEXT,
    "position" INTEGER NOT NULL,
    "outcome" "SurveyBulkActionOutcome" NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "blockers" JSONB,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "SurveyBulkActionItem_pkey" PRIMARY KEY ("id")
);

-- Both tables are new and empty, so plain index builds block nothing.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS "SurveyBulkAction_workspaceId_requestedById_created_at_idx" ON "SurveyBulkAction"("workspaceId", "requestedById", "created_at");
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS "SurveyBulkAction_requestedById_idx" ON "SurveyBulkAction"("requestedById");
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS "SurveyBulkAction_status_heartbeatAt_idx" ON "SurveyBulkAction"("status", "heartbeatAt");
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS "SurveyBulkAction_expiresAt_idx" ON "SurveyBulkAction"("expiresAt");
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS "SurveyBulkAction_dismissedAt_idx" ON "SurveyBulkAction"("dismissedAt");
-- squawk-ignore require-concurrent-index-creation
CREATE UNIQUE INDEX IF NOT EXISTS "SurveyBulkActionItem_bulkActionId_surveyId_key" ON "SurveyBulkActionItem"("bulkActionId", "surveyId");

-- One queued or running action per requester and workspace. Prisma cannot declare a partial index, so it
-- lives only here; the model's comment points to it. A concurrent second insert fails on this index.
-- squawk-ignore require-concurrent-index-creation
CREATE UNIQUE INDEX IF NOT EXISTS "SurveyBulkAction_workspaceId_requestedById_active_key" ON "SurveyBulkAction"("workspaceId", "requestedById") WHERE "status" IN ('queued', 'running');

-- AddForeignKey
-- squawk-ignore constraint-missing-not-valid, adding-foreign-key-constraint
DO $$
BEGIN
  ALTER TABLE "SurveyBulkAction" ADD CONSTRAINT "SurveyBulkAction_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
-- squawk-ignore constraint-missing-not-valid, adding-foreign-key-constraint
DO $$
BEGIN
  ALTER TABLE "SurveyBulkAction" ADD CONSTRAINT "SurveyBulkAction_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
-- squawk-ignore constraint-missing-not-valid, adding-foreign-key-constraint
DO $$
BEGIN
  ALTER TABLE "SurveyBulkActionItem" ADD CONSTRAINT "SurveyBulkActionItem_bulkActionId_fkey" FOREIGN KEY ("bulkActionId") REFERENCES "SurveyBulkAction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

COMMIT;
