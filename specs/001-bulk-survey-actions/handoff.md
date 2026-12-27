# Handoff: Bulk Survey Actions

Notes for whoever continues this feature without the original conversation, a cloud session included.
[tasks.md](./tasks.md) says what is done. This file holds what the other documents do not say.

## Where it stands (2026-12-27)

- Every task but T075 is done. The feature works from the Survey list, and its texts are translated.
- Typecheck passes. Of about 45,000 unit tests one failed, a SAML timing test that passes on its own. All 3,220
  integration tests pass or are skipped, with the setup below.
- What is left is outside this container: run `pnpm db:migrate:dev` in every other environment, and clear or reset the
  original local database (T075).
- How it all works, with diagrams: [README](../../apps/web/modules/survey/bulk-actions/README.md).
- The pull request is open in the fork. Its text is in [pull-request.md](./pull-request.md).
- `pnpm turbo run lint:code` still has not finished on a machine with 8 GB of memory. Type-aware lint passed on every
  changed file.

## Start in a fresh container

1. Read `docs/agents/fresh-container.md` for Node, Docker and the app.
2. Spec Kit finds the feature through `.specify/feature.json`, which is not committed. Recreate it:

   ```bash
   echo '{ "feature_directory": "specs/001-bulk-survey-actions" }' > .specify/feature.json
   ```

3. Run `pnpm db:migrate:dev`: the database needs `20261225120000_add_survey_bulk_actions` and
   `20261227120000_add_survey_bulk_action_finished_at_index`.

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

A run takes under a minute. The whole suite takes about 45 minutes. Two things make 11 of its tests fail locally, and
neither comes from this feature:

- `PASSWORD_RESET_DISABLED=1` in `.env`: export `PASSWORD_RESET_DISABLED=0` for the run.
- The test database is copied from the dev one, which changes the order in which a deleted organization's data goes.
  CI builds it from the migrations. To do the same, create `formbricks_ba_test`, run `db:migrate:deploy` on it, apply
  `apps/web/integration/ba-test-schema-shape.sql` and export `TEST_DB_PROVISIONED=1`.

New runner tests start from `lib/runner-fixture.ts`, which runs whole actions against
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

**The login page reloads for ever.** The dev cache is older than the translation files, for example after a pull. Stop
the app, delete `apps/web/.next/dev` and start it again.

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

## About Export

- `lib/run-export.ts` makes the file, and `lib/complete-export.ts` starts, finishes or fails the export around it. An
  export that is retried, resumed or handed over starts from its first survey, because a half-made zip cannot go on.
- Audit records are held back until the file is stored, so a retry does not record a survey twice.
- A survey that would take the file over 500 MB is left out and fails as `unexpected`. The log names the limit.
- To test it end to end, set these in `.env`. They are the bundled RustFS's, from `docker-compose.dev.yml`:

  ```bash
  S3_ACCESS_KEY=devrustfs-service
  S3_SECRET_KEY=devrustfs-service123
  S3_REGION=us-east-1
  S3_BUCKET_NAME=formbricks
  S3_ENDPOINT_URL=http://localhost:9000
  S3_FORCE_PATH_STYLE=1
  ```

- Emails arrive in MailHog, at `http://localhost:8025`.
- With 8 GB of memory, add swap and stop `hub`, `hub-worker` and `cube` first. Without that the typecheck is killed, and
  the dev server restarts in the middle of requests.

## Decided in the code review

- **Errors.** A survey whose change threw, or answered 500 or higher, stays `running` and the job's next attempt tries
  it again. Only the last attempt records `unexpected`.
- **Waiting actions.** A `queued` action that no worker has started is queued again under the same dispatch number, so
  it keeps its place. It is given up after 24 hours. Only a worker that went silent uses up one of the 3 dispatches.
- **Empty workspace.** The Survey list keeps its table, not the empty state, while there is a result or download to show.
- **No file storage.** Export is greyed out, with the existing text "File storage not set up".

Known gaps, accepted for now:

- The 500 MB limit shows the reader the general "unexpected" text. A text of its own needs new translations.
- A survey that someone else deleted during the action is listed as "Unavailable survey".
- The warning about leaving during an export shows on the Survey list only.
- The creatives and retention warnings have only been tested with mocked licences, not seen on screen.
- Nobody has watched a new user try this (SC-005), and no real screen reader was used.
- There is no query-count test. An action is limited to 100 surveys and runs in the background.
