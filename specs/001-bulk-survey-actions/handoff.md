# Handoff: Bulk Survey Actions

Notes for whoever continues this feature without the original conversation, a cloud session included.
[tasks.md](./tasks.md) says what is done. This file holds what the other documents do not say.

## Where it stands (2026-12-26)

- T001 to T051 are done: bulk Pause, Close, Archive and Delete work from the Survey list.
- Export (Phase 6, T052 to T067) has not been started. The API answers `bulk_action_unavailable` for it, and the
  bulk bar has no Export button yet.
- Phase 7 is open. Lint, typecheck, the affected unit tests and the module's 30 integration tests passed.

## Start in a fresh container

1. Read `docs/agents/fresh-container.md` for Node, Docker and the app.
2. Spec Kit finds the feature through `.specify/feature.json`, which is not committed. Recreate it:

   ```bash
   echo '{ "feature_directory": "specs/001-bulk-survey-actions" }' > .specify/feature.json
   ```

3. Run `pnpm db:migrate:dev`: the database needs `20261225120000_add_survey_bulk_actions`.
4. Continue with `/speckit-implement`, from T052.

## Run the integration tests

They need PostgreSQL, Valkey and SpiceDB. Use a SpiceDB of their own, so that the test schema and relationships
never touch the one the app uses:

```bash
docker run -d --name bulk-actions-test-spicedb -p 127.0.0.1:50061:50051 authzed/spicedb:v1.58.0 \
  serve --datastore-engine memory --grpc-preshared-key bulk-actions-test-key

export AUTHZED_ENDPOINT=localhost:50061 AUTHZED_TOKEN=bulk-actions-test-key
pnpm authzed:schema apply

# The names Docker gave the services: see `docker ps`. They start with the checkout's folder name.
export TEST_DB_CONTAINER=formbricks-forked-postgres-1 TEST_REDIS_CONTAINER=formbricks-forked-valkey-1
(cd apps/web && pnpm test:integration bulk-actions/lib/)

docker rm -f bulk-actions-test-spicedb
```

A run takes under a minute. New runner tests start from `lib/runner-fixture.ts`, which runs whole actions against
the real services. Its surveys need `blocks`: a status change of an empty survey is refused with 422.

## Run the browser tests

Run them from the repo root, where the Playwright config is, with the app already up:

```bash
pnpm exec playwright install chromium
pnpm exec playwright test survey-archive --project=chromium --workers=1
```

**Known failures on a fresh dev server.** Next.js compiles each route on its first request, often for longer than
the 5 seconds an assertion waits. The first runs then fail one step further each time: on "Survey archived",
"Survey restored", the confirmation closing, or the result disappearing after Dismiss. Run the file again until
every route has been compiled (it took four runs here). A failure that stays at the same step is a real one.

A click before the page is interactive is lost. Use `clickUntilVisible` for the first click after a page load.

## Save time

- Run heavy commands one at a time. Lint, typecheck and tests together ran the original machine out of memory, and
  commands of 35 seconds took over 10 minutes.
- `pnpm turbo run lint:code` lints the whole repository, 15 minutes here. `--filter` matches nothing, because it is a
  root task. While working, lint only the changed files, and run the full lint once at the end:

  ```bash
  (git diff --name-only HEAD; git ls-files -o --exclude-standard) | grep -E '\.tsx?$' | tr '\n' '\0' |
    xargs -0 pnpm exec oxlint --type-aware --quiet
  ```

- A plain `tsc` on `apps/web` runs out of memory. Use `pnpm turbo run typecheck --filter=@formbricks/web`.
- `packages/database/src/prisma.ts` re-exports only some Prisma types. For another one, use
  `Parameters<typeof prisma.model.method>[0]`.

## Found on the way

- **Fixed outside this feature:** `ensureV3WorkspaceLanguages` (`apps/web/app/api/v3/surveys/languages.ts`) used an
  upsert that failed when two surveys of a workspace without that language were saved at once. Bulk Pause does
  exactly that. It now inserts with `skipDuplicates` and reads the rows back.
- In development, each confirmation logs a 400 on `/previews` beside the 200. React mounts the dialog twice and
  cancels the first request while it is being sent.
- Without a licence key there is no Creatives access, so the confirmations do not mention creatives. The result of a
  refused delete still names them, as the row menu does.

## For Export

- `lib/process-bulk-action.ts` runs one runner per survey. An export also needs a step that finishes the zip, one that
  discards it on failure, and a full restart when it resumes.
- The notify job can be queued (`enqueueSurveyBulkActionNotifyJob`), but its handler is not registered in
  `apps/web/lib/jobs/recurring-registrations.ts`. When it is, add `surveyBulkActionNotify` to `ONE_SHOT_JOB_NAMES`
  in `instrumentation-jobs.test-fixture.ts`.
- `lib/reconcile-bulk-actions.ts` keeps rows with a `storageKey`. Deleting expired files is part of T064.
- `hooks/use-bulk-actions.ts` never reports an action as seen. Exports need it: it is what stops the email.
- `lib/texts.ts` and `components/bulk-action-status.tsx` leave exports out through `TSurveyBulkChange`.
- Worker code must pass `queueAuditEventWithoutRequest`: the normal audit queue needs a request.
- Models to follow: `modules/storage/attachment-export/process-attachment-export-job.ts` for the upload, and
  `app/api/(internal)/surveys/[surveyId]/attachment-exports/[exportId]/download/route.ts` for the download.
- Testing it end to end needs storage: the `S3_*` settings were empty in the original environment.
