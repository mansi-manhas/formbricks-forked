# Handoff: Bulk Survey Actions

Notes for whoever continues this feature without the original conversation, a cloud session included.
[tasks.md](./tasks.md) says what is done. This file holds what the other documents do not say.

## Where it stands (2026-12-26)

- T001 to T067 are done: bulk Pause, Close, Archive, Delete and Export work from the Survey list.
- Phase 7 has not been started. T070, T075 and T076 must not be missed before merging.
- For Phase 6, typecheck, the affected unit tests and the module's 46 integration tests passed. Type-aware lint passed
  on every changed file, but not on the whole repository: that run did not finish on a machine with 8 GB of memory.
- Quickstart scenarios 7 to 11 were checked in a browser, with the bundled RustFS and MailHog.

## Start in a fresh container

1. Read `docs/agents/fresh-container.md` for Node, Docker and the app.
2. Spec Kit finds the feature through `.specify/feature.json`, which is not committed. Recreate it:

   ```bash
   echo '{ "feature_directory": "specs/001-bulk-survey-actions" }' > .specify/feature.json
   ```

3. Run `pnpm db:migrate:dev`: the database needs `20261225120000_add_survey_bulk_actions`.
4. Continue with `/speckit-implement`, from T068.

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

## About Export

- `lib/run-export.ts` makes the file, and `lib/complete-export.ts` starts, finishes or fails the export around it. An
  export that is retried, resumed or handed over starts from its first survey, because a half-made zip cannot go on.
- Audit records are held back until the file is stored, so a retry does not record a survey twice.
- A survey that would take the file over 500 MB is left out and fails as `unexpected`.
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
